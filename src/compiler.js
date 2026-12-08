// Spark v0.3.0 Compiler (Spark AST -> Forge 3 IR) and canonical Spark source formatter.
import { parseSpark } from './parser.js';
import { assertValidSpark } from './analyzer.js';
import { lexSpark } from './lexer.js';
import { SparkDiagnosticError } from './diagnostics.js';

function forgeSafeName(name) {
  return String(name).replace(/\./g, '__');
}

function emitAction(act, indent, filename) {
  switch (act.type) {
    case 'set': return `${indent}${act.target} = ${act.expr}`;
    case 'add': return `${indent}${act.target} += ${act.expr}`;
    case 'subtract': return `${indent}${act.target} -= ${act.expr}`;
    case 'push': return `${indent}append(${act.target}, ${act.expr})`;
    case 'remove': return `${indent}remove(${act.target}, ${act.expr})`;
    case 'open': return `${indent}go(${JSON.stringify(act.screen)})`;
    case 'back': return `${indent}back()`;
    case 'toast': return `${indent}notify(${act.expr})`;
    case 'alert': return `${indent}notify(${act.messageExpr})`;
    case 'callAction': return `${indent}${forgeSafeName(act.name)}(${act.args.join(', ')})`;
    case 'raw': return `${indent}${act.raw}`;
    case 'if': {
      const thenBody = act.children.map(c => emitAction(c, indent + '  ', filename)).join('\n');
      let out = `${indent}if ${act.condition} {\n${thenBody}\n${indent}}`;
      if (act.otherwise?.length) {
        const elseBody = act.otherwise.map(c => emitAction(c, indent + '  ', filename)).join('\n');
        out += ` else {\n${elseBody}\n${indent}}`;
      }
      return out;
    }
    case 'confirm':
      return act.children.map(c => emitAction(c, indent, filename)).join('\n');
    case 'try': {
      const tryCode = act.tryBody.map(c => emitAction(c, indent + '  ', filename)).join('\n');
      const catchCode = act.catchBody.map(c => emitAction(c, indent + '  ', filename)).join('\n');
      return `${indent}try {\n${tryCode}\n${indent}} catch ${act.catchVar || 'error'} {\n${catchCode}\n${indent}}`;
    }
    case 'fetch': {
      const method = JSON.stringify(act.method || 'GET');
      const body = act.bodyExpr || 'null';
      const headers = act.headersExpr || 'null';
      const timeout = act.timeoutMs || 10000;
      return `${indent}fetch(${method}, ${act.urlExpr}, ${body}, ${headers}, ${timeout}, ${act.target})`;
    }
    case 'notifyLocal':
      return `${indent}notify(${act.titleExpr} + ": " + ${act.messageExpr})`;
    case 'capturePhoto':
    case 'pickPhoto':
    case 'captureVideo':
    case 'getLocation':
    case 'watchLocation':
    case 'stopLocation':
    case 'scheduleNotification':
    case 'cancelNotifications':
    case 'vibrate':
    case 'authenticate':
    case 'secureSave':
    case 'secureRead':
    case 'secureDelete':
    case 'recordAudio':
    case 'stopRecording':
    case 'playAudio':
    case 'pauseAudio':
    case 'resumeAudio':
    case 'stopAudio':
    case 'writeFile':
    case 'readFile':
    case 'deleteFile':
    case 'listFiles':
    case 'getDevice':
    case 'watchMotion':
    case 'stopMotion':
    case 'share':
    case 'copyClipboard':
    case 'readClipboard':
    case 'openUrl':
    case 'requestPermission':
    case 'checkCapability':
      throw new SparkDiagnosticError({
        message: `Native action "${act.type}" is not supported in legacy Forge 3 IR compilation.`,
        line: act.line || 1,
        column: act.column || 1,
        filename,
        suggestion: 'Run this app with SparkRuntime, `spark build --target web`, or `spark build --target ios`.',
        code: 'SPARK_FORGE_NATIVE_ONLY'
      });
    default: return '';
  }
}

function emitUiNode(node, indent, filename) {
  const next = indent + '  ';
  switch (node.type) {
    case 'if': {
      const thenBody = node.children.map(c => emitUiNode(c, next, filename)).join('\n');
      let out = `${indent}if ${node.condition} {\n${thenBody}\n${indent}}`;
      if (node.otherwise?.length) {
        const elseBody = node.otherwise.map(c => emitUiNode(c, next, filename)).join('\n');
        out += ` else {\n${elseBody}\n${indent}}`;
      }
      return out;
    }
    case 'for': {
      const body = node.children.map(c => emitUiNode(c, next, filename)).join('\n');
      return `${indent}each ${node.variable} in ${node.sourceExpr} {\n${body}\n${indent}}`;
    }
    case 'sheet': {
      const body = node.children.map(c => emitUiNode(c, next + '  ', filename)).join('\n');
      return `${indent}if ${node.bind} {\n${next}card spacing: 12 {\n${next}  text ${node.titleExpr} size: 20 weight: 700\n${body}\n${next}  button "Close" variant: "ghost" { ${node.bind} = false }\n${next}}\n${indent}}`;
    }
    case 'use': {
      const propPairs = Object.entries(node.args || {}).map(([k, v]) => `${k}: ${v}`).join(' ');
      return `${indent}use ${forgeSafeName(node.name)}${propPairs ? ' ' + propPairs : ''}`;
    }
    case 'card':
    case 'stack':
    case 'row':
    case 'scroll': {
      const body = node.children.map(c => emitUiNode(c, next, filename)).join('\n');
      const spacing = node.type === 'scroll' ? '' : ` spacing: ${node.spacing}`;
      return `${indent}${node.type}${spacing} {\n${body}\n${indent}}`;
    }
    case 'grid': {
      const body = node.children.map(c => emitUiNode(c, next, filename)).join('\n');
      return `${indent}grid columns: ${node.columns} spacing: ${node.spacing} {\n${body}\n${indent}}`;
    }
    case 'button': {
      const variant = node.variant === 'ghost' ? ' variant: "ghost"' : '';
      const body = node.actions.map(a => emitAction(a, next, filename)).join('\n');
      return `${indent}button ${node.labelExpr}${variant} {\n${body}\n${indent}}`;
    }
    case 'search': return `${indent}input ${node.placeholderExpr} bind: ${node.bind}`;
    case 'loading': return `${indent}badge ${node.labelExpr}`;
    case 'empty': return `${indent}card spacing: 6 {\n${next}text ${node.titleExpr} size: 17 weight: 600\n${next}text ${node.subtitleExpr} size: 13 muted: true\n${indent}}`;
    case 'title': return `${indent}text ${node.expr} size: 32 weight: 700`;
    case 'subtitle': return `${indent}text ${node.expr} size: 20 weight: 600`;
    case 'note': return `${indent}text ${node.expr} size: 14 muted: true`;
    case 'text': return `${indent}text ${node.expr}`;
    case 'badge': return `${indent}badge ${node.expr}`;
    case 'icon': return `${indent}icon ${node.expr}`;
    case 'image': return `${indent}image ${node.expr} height: 180 fit: "cover"`;
    case 'divider': return `${indent}divider`;
    case 'spacer': return `${indent}spacer`;
    case 'input': {
      let line = `${indent}input ${node.placeholderExpr} bind: ${node.bind}`;
      if (node.onSubmit?.length) {
        const body = node.onSubmit.map(a => emitAction(a, next, filename)).join('\n');
        line += ` on submit {\n${body}\n${indent}}`;
      }
      return line;
    }
    case 'notes': return `${indent}textarea ${node.placeholderExpr} bind: ${node.bind} rows: 4`;
    case 'toggle': return `${indent}toggle ${node.labelExpr} bind: ${node.bind}`;
    case 'slider': return `${indent}slider bind: ${node.bind} min: ${node.min} max: ${node.max} step: ${node.step}`;
    case 'picker': return `${indent}select ${node.labelExpr} bind: ${node.bind} options: ${node.optionsExpr}`;
    case 'progress': return `${indent}progress value: ${node.valueExpr} max: ${node.maxExpr}`;
    default: return '';
  }
}

export function compileAstToForge(ast) {
  const filename = ast.filename || '<source>';
  const decls = (ast.variables || []).map(v => `  ${v.persistent ? 'persist' : 'state'} ${v.name} = ${v.expr}`);
  const themeBlock = ast.hasTheme
    ? [`  theme { accent: "${ast.theme.accent}" background: "${ast.theme.background}" surface: "${ast.theme.surface}" text: "${ast.theme.text}" }`]
    : [];
  const actions = (ast.actions || []).map(a => {
    const params = a.params.map(p => p.name).join(', ');
    const body = a.body.map(s => emitAction(s, '    ', a.filename || filename)).join('\n');
    return `  action ${forgeSafeName(a.name)}(${params}) {\n${body}\n  }`;
  });
  const components = (ast.components || []).map(c => {
    const params = c.params.map(p => p.name).join(', ');
    const body = c.children.map(n => emitUiNode(n, '    ', c.filename || filename)).join('\n');
    return `  component ${forgeSafeName(c.name)}(${params}) {\n${body}\n  }`;
  });
  const tabBar = (ast.tabs || []).length
    ? `\n      divider\n      row spacing: 8 {\n${ast.tabs.map(t => `        button ${JSON.stringify(`${t.icon} ${t.label}`)} variant: "ghost" { go(${JSON.stringify(t.screen)}) }`).join('\n')}\n      }`
    : '';
  const screens = (ast.screens || []).map(s => {
    const body = s.children.map(c => emitUiNode(c, '      ', filename)).join('\n');
    return `  screen ${s.name} {\n    stack spacing: 16 {\n${body}${tabBar}\n    }\n  }`;
  });
  return [
    `app ${JSON.stringify(ast.name)} {`,
    ...decls,
    ...themeBlock,
    ...actions,
    ...components,
    ...screens,
    '}'
  ].join('\n');
}

export function compileSpark(source, filename = '<source>') {
  const ast = parseSpark(source, filename);
  const analysis = assertValidSpark(ast, source);
  const forge = compileAstToForge(ast);
  return { ast, analysis, forge };
}

export function compileSparkToForge(source, filename = '<source>') {
  return compileSpark(source, filename).forge;
}

export function formatSpark(source, filename = '<source>') {
  lexSpark(source, filename);
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const indentLevels = [0];
  const out = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    const rawIndent = raw.match(/^[ ]*/)[0].length;
    while (indentLevels.length > 1 && rawIndent < indentLevels[indentLevels.length - 1]) {
      indentLevels.pop();
    }
    if (rawIndent > indentLevels[indentLevels.length - 1]) {
      indentLevels.push(rawIndent);
    }
    const depth = indentLevels.length - 1;
    out.push('  '.repeat(depth) + trimmed);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}
