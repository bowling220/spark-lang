import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  parseSpark, analyzeSpark, assertValidSpark, SparkRuntime,
  SPARK_BUILTINS, evalSparkExpr, getCompletionMetadata, compileAstToForge
} from '../src/index.js';
import { resolveSparkModules } from '../src/modules.js';
import { exportSparkIos } from '../src/exporters/ios.js';

const execFileAsync = promisify(execFile);
const sparkBin = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/spark.mjs');

test('multi-file module resolution supports named/namespace imports, deduplication, cycle & boundary detection', async () => {
  const rootDir = path.resolve('/virtual/proj');
  const files = {
    [path.join(rootDir, 'src/main.spark')]: `
app "Shop"
import { ProductCard } from "./components/card.spark"
import * as Calc from "./lib/calc.spark"
import "./lib/calc.spark"
var item = {name: "Hat", price: 20}
screen Home:
  use ProductCard(product: item)
  text "{Calc.total(item.price, 3)}"
`,
    [path.join(rootDir, 'src/components/card.spark')]: `
export component ProductCard(product, label = "NEW"):
  card:
    badge label
    title product.name
`,
    [path.join(rootDir, 'src/lib/calc.spark')]: `
export function total(price, qty = 1):
  var sub = price * qty
  return round(sub, 2)
`
  };
  const readFileFn = async p => {
    if (!Object.hasOwn(files, p)) throw new Error('ENOENT');
    return files[p];
  };

  const { ast } = await resolveSparkModules(files[path.join(rootDir, 'src/main.spark')], {
    entryPath: path.join(rootDir, 'src/main.spark'),
    rootDir,
    readFileFn
  });
  const analysis = assertValidSpark(ast);
  assert.equal(analysis.ok, true);
  const rt = new SparkRuntime(ast);
  const visible = rt.getVisibleText();
  assert.ok(visible.includes('NEW'));
  assert.ok(visible.includes('Hat'));
  assert.ok(visible.includes('60'));

  // Circular dependency detection
  const cycFiles = {
    [path.join(rootDir, 'src/a.spark')]: 'app "A"\nimport "./b.spark"\nscreen Home:\n  title "A"\n',
    [path.join(rootDir, 'src/b.spark')]: 'import "./a.spark"\nexport function f():\n  return 1\n'
  };
  await assert.rejects(
    () => resolveSparkModules(cycFiles[path.join(rootDir, 'src/a.spark')], {
      entryPath: path.join(rootDir, 'src/a.spark'),
      rootDir,
      readFileFn: async p => cycFiles[p]
    }),
    /Circular import detected/i
  );

  // Project-root boundary check
  await assert.rejects(
    () => resolveSparkModules('app "Esc"\nimport "../../secret.spark"\nscreen Home:\n  title "X"\n', {
      entryPath: path.join(rootDir, 'src/main.spark'),
      rootDir,
      readFileFn: async () => ''
    }),
    /escapes the project root/i
  );
});

test('semantic analyzer detects recursive components, bad args, type mismatches, and hardcoded secrets', () => {
  const src = `
app "Unsafe"
var count: number = "not a number"
var key = "sk_live_1234567890abcdef"

component A(x):
  use B(y: x)
component B(y):
  use A(x: y)

screen Home:
  use A()
`;
  const ast = parseSpark(src, 'unsafe.spark');
  const res = analyzeSpark(ast, src);
  assert.equal(res.ok, false);
  const codes = res.errors.map(e => e.code);
  assert.ok(codes.includes('SPARK_SEM_TYPE_MISMATCH'));
  assert.ok(codes.includes('SPARK_SEC_SECRET'));
  assert.ok(codes.includes('SPARK_SEM_COMP_CYCLE'));
  assert.ok(codes.includes('SPARK_SEM_COMP_ARG'));
});

test('v0.3 standard library covers list, record, text, math, date, JSON, uuid, and validation', () => {
  const list = [{ id: 1, name: 'Banana', price: 2 }, { id: 2, name: 'Apple', price: 5 }];
  assert.equal(evalSparkExpr('len(filterBy(list, "name", "Apple"))', { list }), 1);
  assert.equal(evalSparkExpr('first(sortBy(list, "price", "desc")).name', { list }), 'Apple');
  assert.equal(evalSparkExpr('len(searchBy(list, "name", "ban"))', { list }), 1);
  assert.equal(evalSparkExpr('sumBy(list, "price")', { list }), 7);
  assert.deepEqual(evalSparkExpr('mapField(list, "id")', { list }), [1, 2]);
  assert.equal(evalSparkExpr('setField({a: 1}, "b", 2).b', {}), 2);
  assert.equal(evalSparkExpr('merge({a: 1}, {b: 3}).b', {}), 3);
  assert.equal(evalSparkExpr('join(split("a,b,c", ","), "-")', {}), 'a-b-c');
  assert.equal(evalSparkExpr('replace("hi world", "world", "spark")', {}), 'hi spark');
  assert.equal(evalSparkExpr('clamp(15, 0, 10)', {}), 10);
  assert.equal(evalSparkExpr('jsonDecode(jsonEncode({ok: true})).ok', {}), true);
  assert.equal(evalSparkExpr('isEmail("dev@spark.dev")', {}), true);
  assert.equal(evalSparkExpr('isUrl("https://spark.dev")', {}), true);
  assert.equal(evalSparkExpr('isEmpty("   ")', {}), true);
  assert.match(evalSparkExpr('today()', {}), /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(evalSparkExpr('uuid()', {}).length >= 32);
  assert.ok(Object.keys(SPARK_BUILTINS).length >= 35);
});

test('async fetch, try/catch, permissions, timeouts, lifecycle hooks, and reusable actions work in SparkRuntime', async () => {
  const src = `
app "NetApp"
var items: list = []
var errMsg: text = ""
var launched: number = 0
var appeared: number = 0

action load(endpoint = "https://api.example.com/items"):
  try:
    fetch endpoint -> items
    toast "Loaded"
  catch error:
    set errMsg to error.message

on launch:
  add 1 to launched

screen Home:
  on appear:
    add 1 to appeared
  button "Load":
    call load()
  button "BadHost":
    call load("https://blocked.evil.test/data")
  button "GoSecond":
    open Second

screen Second:
  title "Second"
`;
  const ast = parseSpark(src, 'net.spark');
  assertValidSpark(ast, src);

  const mockFetch = async (url) => ({
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => JSON.stringify([{ id: 1, url }])
  });

  const rt = new SparkRuntime(ast, {
    fetchImpl: mockFetch,
    networkPermissions: { allowedHosts: ['api.example.com'], timeoutMs: 2000 }
  });

  await rt.launch();
  assert.equal(rt.state.launched, 1);
  assert.equal(rt.state.appeared, 1);

  await rt.clickButtonAsync('Load');
  assert.equal(rt.state.items.length, 1);
  assert.equal(rt.state.errMsg, '');

  // Blocked host caught by try/catch
  await rt.clickButtonAsync('BadHost');
  assert.match(rt.state.errMsg, /not permitted/i);

  // Compiles cleanly to Forge 3.5 async IR (no longer throws SPARK_FORGE_UNSUPPORTED)
  const forgeIr = compileAstToForge(ast);
  assert.ok(forgeIr.includes('try {'));
  assert.ok(forgeIr.includes('fetch("GET"'));

  // Production SwiftUI export includes SparkValue + sparkFetch with zero warnings
  const ios = exportSparkIos(src, { ast });
  assert.ok(ios.files['Sources/ContentView.swift'].includes('enum SparkValue'));
  assert.ok(ios.files['Sources/ContentView.swift'].includes('sparkFetch('));
  assert.equal(ios.diagnostics.length, 0);

  // LSP completion metadata includes declared symbols
  const completions = getCompletionMetadata(ast);
  assert.ok(completions.some(c => c.label === 'load' && c.kind === 'action'));
  assert.ok(completions.some(c => c.label === 'items' && c.kind === 'variable'));
});

test('spark doctor runs cleanly and reports environment & project status', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'spark-doc-'));
  try {
    const { stdout } = await execFileAsync(process.execPath, [sparkBin, 'doctor', tmp]);
    assert.ok(stdout.includes('Spark Doctor'));
    assert.ok(stdout.includes('Target "web": Ready'));
    assert.ok(stdout.includes('Target "ios": SwiftUI'));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
