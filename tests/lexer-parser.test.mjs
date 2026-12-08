import test from 'node:test';
import assert from 'node:assert/strict';
import { lexSpark, parseSpark, SPARK_AST_VERSION, SparkDiagnosticError } from '../src/index.js';

test('lexer emits INDENT, DEDENT, COMMENT, LINE, and EOF tokens accurately', () => {
  const src = '# Comment\napp "Demo"\nscreen Home:\n  title "Hi"\n';
  const tokens = lexSpark(src, 'demo.spark');
  const types = tokens.map(t => t.type);
  assert.deepEqual(types, ['COMMENT', 'LINE', 'LINE', 'INDENT', 'LINE', 'DEDENT', 'EOF']);
});

test('parser generates versioned Spark AST for variables, theme, screens, controls, and actions', () => {
  const src = `
app "Shop"
theme dark ocean
save count = 1
var noteText = ""

screen Home:
  title "Shop"
  input "Notes" -> noteText
  button "Add":
    add 1 to count
    toast "Added"
`;
  const ast = parseSpark(src, 'shop.spark');
  assert.equal(ast.astVersion, SPARK_AST_VERSION);
  assert.equal(ast.name, 'Shop');
  assert.equal(ast.hasTheme, true);
  assert.equal(ast.variables.length, 2);
  assert.equal(ast.variables[0].persistent, true);
  assert.equal(ast.screens.length, 1);
  assert.equal(ast.screens[0].children.length, 3);
  assert.equal(ast.screens[0].children[2].actions[0].type, 'add');
});

test('diagnostics include filename, line, column, source snippet, and beginner tip', () => {
  const badTab = 'app "Bad"\nscreen Home:\n\ttitle "Hi"\n';
  assert.throws(() => lexSpark(badTab, 'bad.spark'), err => {
    assert.ok(err instanceof SparkDiagnosticError);
    const formatted = err.format();
    assert.ok(formatted.includes('bad.spark'));
    assert.ok(formatted.includes('line 3'));
    assert.ok(formatted.includes('Tip:'));
    return true;
  });

  const badQuote = 'app "Bad"\nscreen Home:\n  title "Unclosed\n';
  assert.throws(() => parseSpark(badQuote, 'quote.spark'), /Unclosed text quote/i);

  const badAction = 'app "Bad"\nscreen Home:\n  button "Go":\n    explode everything\n';
  assert.throws(() => parseSpark(badAction, 'act.spark'), /recognize the action/i);
});
