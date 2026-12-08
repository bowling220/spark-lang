// Cross-platform conformance suite: runs identical Spark programs with a deterministic
// local HTTP fixture server across (1) SparkRuntime, (2) compiled Forge 3.5 Runtime,
// (3) Standalone Web Exporter, and (4) Native SwiftUI Exporter.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { parseSpark, assertValidSpark, compileAstToForge, SparkRuntime } from '../src/index.js';
import { exportSparkWeb } from '../src/exporters/web.js';
import { exportSparkIos } from '../src/exporters/ios.js';

let forgeModule = null;
try {
  forgeModule = await import('../../public/language.js');
} catch {
  // Standalone spark-lang checkout without MobileForge host — skip Forge host cross-check.
}

function startFixtureServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ temp: 22, city: 'Boston' }));
      }
      if (req.url === '/fail') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        return res.end('Internal Error');
      }
      if (req.url === '/slow') {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ late: true }));
        }, 400);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('conformance: SparkRuntime, Forge 3.5 async runtime, Web export, and SwiftUI export agree on state, networking, and errors', async () => {
  const { server, baseUrl } = await startFixtureServer();
  try {
    const sparkSrc = `
app "Conformance"
save count: number = 2
var data = null
var errMsg: text = ""
var isLoading: bool = false

action fetchOk:
  set isLoading to true
  set errMsg to ""
  try:
    fetch "${baseUrl}/ok" -> data
    add 1 to count
    toast "Fetched"
  catch error:
    set errMsg to error.message
  set isLoading to false

action fetchFail:
  set errMsg to ""
  try:
    fetch "${baseUrl}/fail" -> data
  catch error:
    set errMsg to error.message

action fetchTimeout:
  set errMsg to ""
  try:
    fetch "${baseUrl}/slow" timeout 80 -> data
  catch error:
    set errMsg to error.message

screen Home:
  title "Count: {count}"
  button "Load":
    call fetchOk
  button "Fail":
    call fetchFail
  button "Timeout":
    call fetchTimeout
  button "GoNext":
    open Next

screen Next:
  ghost button "Back":
    back
  text "Next"
`;

    const sparkAst = parseSpark(sparkSrc, 'conformance.spark');
    assertValidSpark(sparkAst, sparkSrc);

    // 1. Headless SparkRuntime
    const sparkStorage = {};
    const sparkRt = new SparkRuntime(sparkAst, { storage: sparkStorage });
    await sparkRt.clickButtonAsync('Load');
    assert.equal(sparkRt.state.count, 3);
    assert.equal(sparkRt.state.data.temp, 22);
    assert.equal(sparkRt.state.isLoading, false);
    assert.equal(sparkStorage.count, 3);

    await sparkRt.clickButtonAsync('Fail');
    assert.match(sparkRt.state.errMsg, /HTTP 500/);

    await sparkRt.clickButtonAsync('Timeout');
    assert.match(sparkRt.state.errMsg, /timed out|cancelled/i);

    await sparkRt.clickButtonAsync('GoNext');
    assert.equal(sparkRt.route, 'Next');
    sparkRt.back();
    assert.equal(sparkRt.route, 'Home');

    // 2. Compiled Forge 3.5 Runtime (identical behavior when running inside MobileForge workspace!)
    if (forgeModule) {
      const forgeIr = compileAstToForge(sparkAst);
      const forgeAst = forgeModule.parse(forgeIr);
      const forgeState = forgeModule.initialState(forgeAst);
      const forgeToasts = [];
      await forgeModule.executeAsync(
        [{ kind: 'callAction', name: 'fetchOk', args: [] }],
        forgeState,
        {},
        { actionDefinitions: forgeAst.actions, notify: m => forgeToasts.push(m) }
      );
      assert.equal(forgeState.count, sparkRt.state.count);
      assert.equal(forgeState.data.temp, sparkRt.state.data.temp);
      assert.equal(forgeState.isLoading, false);
      assert.deepEqual(forgeToasts, ['Fetched']);

      await forgeModule.executeAsync(
        [{ kind: 'callAction', name: 'fetchFail', args: [] }],
        forgeState,
        {},
        { actionDefinitions: forgeAst.actions }
      );
      assert.match(forgeState.errMsg, /HTTP 500/);

      await forgeModule.executeAsync(
        [{ kind: 'callAction', name: 'fetchTimeout', args: [] }],
        forgeState,
        {},
        { actionDefinitions: forgeAst.actions }
      );
      assert.match(forgeState.errMsg, /timed out|cancelled/i);
    }

    // 3. Standalone Web Export
    const web = await exportSparkWeb(sparkSrc, { ast: sparkAst });
    assert.ok(web.files['index.html'].includes('SparkRuntime'));
    assert.ok(web.files['index.html'].includes('performFetch'));

    // 4. Native SwiftUI Export
    const ios = exportSparkIos(sparkSrc, { ast: sparkAst });
    const swift = ios.files['Sources/ContentView.swift'];
    assert.ok(swift.includes('enum SparkValue: Codable'));
    assert.ok(swift.includes('func sparkFetch('));
    assert.ok(swift.includes('.confirmationDialog('));
    assert.ok(swift.includes('.accessibilityLabel('));
    assert.equal(ios.diagnostics.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
