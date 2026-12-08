// LSP-ready symbol & autocomplete metadata extractor for Spark v0.3.0.
import { RESERVED_KEYWORDS, THEME_PRESETS } from './lexer.js';
import { SPARK_BUILTINS } from './stdlib.js';

export function getCompletionMetadata(ast = null) {
  const items = [];
  for (const kw of RESERVED_KEYWORDS) {
    items.push({ label: kw, kind: 'keyword' });
  }
  for (const fn of Object.keys(SPARK_BUILTINS)) {
    items.push({ label: fn, kind: 'builtin', detail: 'Spark standard library' });
  }
  for (const theme of Object.keys(THEME_PRESETS)) {
    items.push({ label: `theme ${theme}`, kind: 'snippet', detail: 'Theme preset' });
  }
  if (ast) {
    for (const v of ast.variables || []) {
      items.push({
        label: v.name,
        kind: 'variable',
        detail: `${v.persistent ? 'save' : 'var'}${v.typeAnnotation ? `: ${v.typeAnnotation}` : ''}`,
        location: { filename: ast.filename, line: v.line, column: v.column }
      });
    }
    for (const s of ast.screens || []) {
      items.push({
        label: s.name,
        kind: 'screen',
        detail: 'Screen',
        location: { filename: ast.filename, line: s.line, column: s.column }
      });
    }
    for (const c of ast.components || []) {
      const sig = c.params.map(p => p.defaultExpr !== null ? `${p.name} = ${p.defaultExpr}` : p.name).join(', ');
      items.push({
        label: c.name,
        kind: 'component',
        detail: `component ${c.name}(${sig})`,
        location: { filename: c.filename, line: c.line, column: c.column }
      });
    }
    for (const f of ast.functions || []) {
      const sig = f.params.map(p => p.defaultExpr !== null ? `${p.name} = ${p.defaultExpr}` : p.name).join(', ');
      items.push({
        label: f.name,
        kind: 'function',
        detail: `function ${f.name}(${sig})`,
        location: { filename: f.filename, line: f.line, column: f.column }
      });
    }
    for (const a of ast.actions || []) {
      const sig = a.params.map(p => p.defaultExpr !== null ? `${p.name} = ${p.defaultExpr}` : p.name).join(', ');
      items.push({
        label: a.name,
        kind: 'action',
        detail: `action ${a.name}(${sig})`,
        location: { filename: a.filename, line: a.line, column: a.column }
      });
    }
  }
  return items;
}
