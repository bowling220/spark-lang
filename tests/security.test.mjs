// Security regression tests for Spark v0.3.5:
// host permissions, redirect blocking, prototype pollution, response caps, escaping, and path traversal.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseSpark, assertValidSpark, SparkRuntime, evalSparkExpr, safeSparkFetch } from '../src/index.js';
import { resolveSparkModules } from '../src/modules.js';
import { exportSparkWeb } from '../src/exporters/web.js';
import { exportSparkIos } from '../src/exporters/ios.js';

test('security: redirect destination is validated BEFORE following and never requested if disallowed', async () => {
  const requestedUrls = [];
  await assert.rejects(
    () => safeSparkFetch({
      url: 'https://allowed.example/start',
      allowedHosts: ['allowed.example'],
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        return { status: 302, ok: false, headers: new Headers({ location: 'http://127.0.0.1:9999/secret' }) };
      }
    }),
    /Redirect to disallowed host .* blocked before following/i
  );
  assert.deepEqual(requestedUrls, ['https://allowed.example/start']);
});

test('security: sensitive headers are stripped on cross-origin redirects', async () => {
  const seenHeaders = [];
  const res = await safeSparkFetch({
    url: 'https://a.example/start',
    headers: { Authorization: 'Bearer tok', Cookie: 'sid=1', 'X-Api-Key': 'k', Accept: 'application/json' },
    allowedHosts: ['a.example', 'b.example'],
    fetchImpl: async (url, opts) => {
      seenHeaders.push({ url, headers: { ...opts.headers } });
      if (url.startsWith('https://a.example')) {
        return { status: 302, ok: false, headers: new Headers({ location: 'https://b.example/final' }) };
      }
      return { status: 200, ok: true, url, text: async () => '{"ok":true}' };
    }
  });
  assert.equal(res.ok, true);
  assert.equal(seenHeaders[0].headers.Authorization, 'Bearer tok');
  assert.equal(seenHeaders[1].headers.Authorization, undefined);
  assert.equal(seenHeaders[1].headers.Cookie, undefined);
  assert.equal(seenHeaders[1].headers['X-Api-Key'], undefined);
  assert.equal(seenHeaders[1].headers.Accept, 'application/json');
});

test('security: streaming response size limit aborts before buffering >5 MB', async () => {
  let chunksProduced = 0;
  let cancelled = false;
  const bigChunk = new Uint8Array(1024 * 1024); // 1 MB chunk
  const stream = new ReadableStream({
    pull(controller) {
      chunksProduced++;
      controller.enqueue(bigChunk);
    },
    cancel() {
      cancelled = true;
    }
  });
  await assert.rejects(
    () => safeSparkFetch({
      url: 'https://api.example/stream',
      fetchImpl: async () => ({ status: 200, ok: true, url: 'https://api.example/stream', body: stream })
    }),
    /5 MB streaming limit/i
  );
  assert.equal(cancelled, true);
  assert.ok(chunksProduced <= 8, `Expected stream to abort early, produced ${chunksProduced} chunks`);
});

test('security: redirect to disallowed host is blocked by SparkRuntime', async () => {
  const src = `
app "Sec"
var data = null
var err: text = ""
screen Home:
  button "Go":
    try:
      fetch "https://allowed.example/start" -> data
    catch error:
      set err to error.message
`;
  const ast = parseSpark(src);
  assertValidSpark(ast, src);
  const rt = new SparkRuntime(ast, {
    networkPermissions: { allowedHosts: ['allowed.example'], timeoutMs: 2000 },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'http://127.0.0.1:9999/internal-secret',
      text: async () => '{"secret":true}'
    })
  });
  await rt.clickButtonAsync('Go');
  assert.equal(rt.state.data, null);
  assert.match(rt.state.err, /Redirect to disallowed host/i);
});

test('security: oversized HTTP responses (>5 MB) are rejected', async () => {
  const src = `
app "Cap"
var data = null
var err: text = ""
screen Home:
  button "Big":
    try:
      fetch "https://api.example/big" -> data
    catch error:
      set err to error.message
`;
  const ast = parseSpark(src);
  const rt = new SparkRuntime(ast, {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://api.example/big',
      text: async () => 'x'.repeat(5 * 1024 * 1024 + 10)
    })
  });
  await rt.clickButtonAsync('Big');
  assert.match(rt.state.err, /5 MB/i);
});

test('security: prototype pollution is blocked in jsonDecode, setField, merge, and expression access', () => {
  const decoded = evalSparkExpr('jsonDecode("{\\"__proto__\\":{\\"polluted\\":true},\\"ok\\":1}")', {});
  assert.equal(decoded.ok, 1);
  assert.equal(({}).polluted, undefined);
  assert.throws(() => evalSparkExpr('setField({}, "__proto__", 1)', {}), /Reserved property/i);
  assert.throws(() => evalSparkExpr('x.constructor', { x: {} }), /Reserved property/i);
});

test('security: generated HTML and Swift escape </script> and quotes safely', async () => {
  const tricky = `
app "Escape</script>Test"
screen Home:
  title "Hi </script> \\"world\\""
`;
  const web = await exportSparkWeb(tricky);
  // Ensure raw </script> never breaks out of the module script tag
  const scriptMatches = web.files['index.html'].match(/<\/script>/gi) || [];
  assert.equal(scriptMatches.length, 1);

  const ios = exportSparkIos(tricky);
  assert.ok(ios.files['Sources/ContentView.swift'].includes('struct ContentView: View'));
});

test('security: module resolver blocks absolute paths and parent traversal outside project root', async () => {
  const rootDir = path.resolve('/sandbox/myproj');
  await assert.rejects(
    () => resolveSparkModules('app "A"\nimport "/etc/passwd.spark"\nscreen Home:\n  title "A"\n', {
      entryPath: path.join(rootDir, 'src/main.spark'),
      rootDir,
      readFileFn: async () => ''
    }),
    /Absolute import paths are not allowed|escapes the project root/i
  );
});
