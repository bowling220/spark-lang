import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpark, analyzeSpark, compileSpark, formatSpark,
  SparkRuntime, SPARK_BUILTINS, evalSparkExpr
} from '../src/index.js';

test('semantic analyzer catches undeclared variables, unknown screens, reserved names, and bad ranges', () => {
  const broken = `
app "Broken"
var screen = 1
var count = 0
var count = 2

screen Home:
  input "Name" -> missingVar
  slider 100 to 10 -> count
  grid 9:
    text "Too wide"
  button "Go":
    open Nowhere
    add 1 to ghostVar
`;
  const ast = parseSpark(broken, 'broken.spark');
  const result = analyzeSpark(ast, broken);
  assert.equal(result.ok, false);
  const codes = result.errors.map(e => e.code);
  assert.ok(codes.includes('SPARK_SEM_RESERVED'));
  assert.ok(codes.includes('SPARK_SEM_DUP_VAR'));
  assert.ok(codes.includes('SPARK_SEM_UNDECLARED_BIND'));
  assert.ok(codes.includes('SPARK_SEM_SLIDER'));
  assert.ok(codes.includes('SPARK_SEM_GRID'));
  assert.ok(codes.includes('SPARK_SEM_UNKNOWN_SCREEN'));
  assert.ok(codes.includes('SPARK_SEM_UNDECLARED_VAR'));
});

test('Spark standard library builtins evaluate cleanly without DOM', () => {
  assert.equal(evalSparkExpr('len("hello")', {}), 5);
  assert.equal(evalSparkExpr('trim("  hi  ")', {}), 'hi');
  assert.equal(evalSparkExpr('upper("abc")', {}), 'ABC');
  assert.equal(evalSparkExpr('lower("XYZ")', {}), 'xyz');
  assert.equal(evalSparkExpr('round(3.14159, 2)', {}), 3.14);
  assert.equal(evalSparkExpr('min(5, 2, 9)', {}), 2);
  assert.equal(evalSparkExpr('max(5, 2, 9)', {}), 9);
  assert.equal(evalSparkExpr('contains(["a", "b"], "b")', {}), true);
  assert.equal(evalSparkExpr('number("42.5")', {}), 42.5);
  assert.equal(evalSparkExpr('text(123)', {}), '123');
  assert.ok(Object.keys(SPARK_BUILTINS).length >= 35);
});

test('SparkRuntime runs headlessly with persistence, navigation, loops, and atomic rollback', () => {
  const src = `
app "Counter"
save count = 0
save items = ["One"]

screen Home:
  title "Count: {count}"
  button "+1":
    add 1 to count
    toast "Now {count}"
  button "Fail":
    add 99 to count
    remove 99 from items
  button "Next":
    open Second

screen Second:
  button "Back":
    back
  text "Second screen"
`;
  const { ast } = compileSpark(src, 'counter.spark');
  const storage = {};
  const rt = new SparkRuntime(ast, { storage });
  assert.equal(rt.state.count, 0);
  rt.clickButton('+1');
  assert.equal(rt.state.count, 1);
  assert.equal(storage.count, 1);
  assert.deepEqual(rt.toasts, ['Now 1']);

  // Failed action rolls back state atomically
  assert.throws(() => rt.clickButton('Fail'), /Index out of bounds/);
  assert.equal(rt.state.count, 1);

  // Navigation & persistence across fresh runtime instance
  rt.clickButton('Next');
  assert.equal(rt.route, 'Second');
  rt.clickButton('Back');
  assert.equal(rt.route, 'Home');

  const rt2 = new SparkRuntime(ast, { storage });
  assert.equal(rt2.state.count, 1);
  assert.ok(rt2.getVisibleText().includes('Count: 1'));
});

test('formatSpark normalizes indentation cleanly while preserving comments', () => {
  const messy = '# Top\napp "A"\n\n\nscreen Home:\n    title "Hi"\n    button "Go":\n        toast "Ok"\n';
  const formatted = formatSpark(messy);
  assert.equal(formatted, '# Top\napp "A"\n\nscreen Home:\n  title "Hi"\n  button "Go":\n    toast "Ok"\n');
});
