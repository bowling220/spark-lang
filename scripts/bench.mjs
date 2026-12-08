// Real performance benchmark suite for Spark v0.3.5 (actual measured timings, no estimates).
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSparkProject } from '../src/manifest.js';
import { resolveSparkModules } from '../src/modules.js';
import { assertValidSpark, compileAstToForge, SparkRuntime, parseSpark } from '../src/index.js';

const examplesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../examples');

async function main() {
  // 1. Multi-file project compilation (weather-app)
  const proj = await loadSparkProject(path.join(examplesDir, 'weather-app'));
  const tCompile0 = performance.now();
  const { ast } = await resolveSparkModules(proj.source, { entryPath: proj.entryPath, rootDir: proj.rootDir });
  assertValidSpark(ast, proj.source);
  compileAstToForge(ast);
  const compileMs = performance.now() - tCompile0;

  // 2. Runtime initialization
  const tInit0 = performance.now();
  const rt = new SparkRuntime(ast);
  const initMs = performance.now() - tInit0;

  // 3. Large list rendering (1,000 items)
  const bigSrc = `
app "BigList"
var items = []
screen Home:
  for item in items:
    text item
`;
  const bigAst = parseSpark(bigSrc);
  const bigRt = new SparkRuntime(bigAst);
  bigRt.setState('items', Array.from({ length: 1000 }, (_, i) => `Item #${i + 1}`));
  const tList0 = performance.now();
  const rendered = bigRt.getVisibleText();
  const listRenderMs = performance.now() - tList0;

  // 4. 500 state updates latency
  const counterSrc = 'app "C"\nvar n = 0\nscreen Home:\n  button "+1":\n    add 1 to n\n';
  const cRt = new SparkRuntime(parseSpark(counterSrc));
  const tUpd0 = performance.now();
  for (let i = 0; i < 500; i++) cRt.clickButton('+1');
  const updateAvgMs = (performance.now() - tUpd0) / 500;

  // 5. Async cancellation latency
  const cancelSrc = 'app "Cancel"\nvar d = null\nvar err = ""\nscreen Home:\n  button "Go":\n    try:\n      fetch "https://slow.local/x" -> d\n    catch error:\n      set err to error.message\n';
  const cancelRt = new SparkRuntime(parseSpark(cancelSrc), {
    fetchImpl: (_url, opts) => new Promise((_res, rej) => {
      opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('Aborted'), { name: 'AbortError' })));
    })
  });
  const tCancel0 = performance.now();
  const inflight = cancelRt.clickButtonAsync('Go');
  cancelRt.cancelRequests();
  await inflight;
  const cancelMs = performance.now() - tCancel0;

  const heapMb = (process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2);
  console.log(JSON.stringify({
    compileMultiFileMs: Number(compileMs.toFixed(2)),
    runtimeInitMs: Number(initMs.toFixed(2)),
    render1000ItemsMs: Number(listRenderMs.toFixed(2)),
    renderedCount: rendered.length,
    avgStateUpdateMs: Number(updateAvgMs.toFixed(4)),
    asyncCancelMs: Number(cancelMs.toFixed(2)),
    heapUsedMB: Number(heapMb)
  }, null, 2));
}

main();
