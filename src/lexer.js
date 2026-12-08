// Indentation-aware Spark Lexer / Tokenizer (zero external dependencies).
import { SparkDiagnosticError } from './diagnostics.js';

export const THEME_PRESETS = {
  'dark mint': { accent: '#b9f66b', background: '#111813', surface: '#202a22', text: '#f4f7ef' },
  'dark ocean': { accent: '#6ee7b7', background: '#0d131a', surface: '#18222e', text: '#f1f5f9' },
  'dark sunset': { accent: '#fb923c', background: '#1a1215', surface: '#2a1d22', text: '#fff5f0' },
  'dark violet': { accent: '#c084fc', background: '#13111c', surface: '#221e32', text: '#f5f3ff' },
  'light': { accent: '#2563eb', background: '#f8fafc', surface: '#e2e8f0', text: '#0f172a' }
};

export const RESERVED_KEYWORDS = new Set([
  'app', 'theme', 'accent', 'background', 'surface', 'text',
  'import', 'export', 'as', 'component', 'function', 'action', 'return', 'use', 'call',
  'save', 'var', 'screen', 'tabs', 'tab', 'sheet', 'search', 'loading', 'empty',
  'on', 'launch', 'appear', 'disappear', 'foreground', 'background',
  'try', 'catch', 'fetch', 'confirm', 'alert',
  'if', 'else', 'for', 'in', 'by', 'when',
  'card', 'stack', 'row', 'scroll', 'grid',
  'title', 'subtitle', 'note', 'badge', 'icon', 'image', 'divider', 'space', 'spacer',
  'button', 'ghost', 'input', 'notes', 'toggle', 'slider', 'picker', 'progress',
  'set', 'to', 'add', 'subtract', 'from', 'push', 'remove', 'open', 'back', 'toast',
  'true', 'false', 'null'
]);

export function isSparkSource(source) {
  if (typeof source !== 'string') return false;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('#')) continue;
    if (/^(app|import|export|component|function|action)\s+/.test(line) && !line.includes('{')) return true;
    return false;
  }
  return false;
}

export function lexSpark(source, filename = '<source>') {
  if (typeof source !== 'string') {
    throw new SparkDiagnosticError({
      message: 'Spark source code must be text.',
      filename,
      code: 'SPARK_LEX_TYPE'
    });
  }
  if (source.length > 1024 * 1024) {
    throw new SparkDiagnosticError({
      message: 'Spark source files are limited to 1 MB.',
      filename,
      code: 'SPARK_LEX_SIZE'
    });
  }

  const tokens = [];
  const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
  const indentStack = [0];

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const lineNum = i + 1;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      tokens.push({ type: 'COMMENT', value: trimmed, line: lineNum, column: raw.indexOf(trimmed[0]) + 1, indent: raw.match(/^[ ]*/)[0].length });
      continue;
    }
    if (/^\t/.test(raw) || /^ *\t/.test(raw)) {
      throw new SparkDiagnosticError({
        message: 'Tabs are not allowed for indentation in Spark.',
        line: lineNum,
        column: raw.indexOf('\t') + 1,
        filename,
        source,
        suggestion: 'Replace leading tabs with 2 spaces per indentation level.',
        code: 'SPARK_LEX_TAB'
      });
    }
    const indent = raw.match(/^[ ]*/)[0].length;
    const prevIndent = indentStack[indentStack.length - 1];
    if (indent > prevIndent) {
      indentStack.push(indent);
      tokens.push({ type: 'INDENT', value: indent, line: lineNum, column: 1, indent });
    } else if (indent < prevIndent) {
      while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
        indentStack.pop();
        tokens.push({ type: 'DEDENT', value: indent, line: lineNum, column: 1, indent });
      }
      if (indent !== indentStack[indentStack.length - 1]) {
        throw new SparkDiagnosticError({
          message: `Inconsistent indentation (${indent} spaces).`,
          line: lineNum,
          column: 1,
          filename,
          source,
          suggestion: `Align this line with an earlier indentation level (${indentStack.join(', ')} spaces).`,
          code: 'SPARK_LEX_INDENT'
        });
      }
    }

    // Strip trailing inline comment outside strings
    let code = trimmed;
    let inQuote = null;
    for (let j = 0; j < code.length; j++) {
      const ch = code[j];
      if (inQuote) {
        if (ch === '\\') { j++; continue; }
        if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'") inQuote = ch;
        else if (ch === '/' && code[j + 1] === '/') { code = code.slice(0, j).trimEnd(); break; }
      }
    }
    if (inQuote) {
      throw new SparkDiagnosticError({
        message: 'Unclosed text quote on this line.',
        line: lineNum,
        column: indent + code.length,
        filename,
        source,
        suggestion: `Add a matching closing ${inQuote} at the end of the text.`,
        code: 'SPARK_LEX_QUOTE'
      });
    }

    tokens.push({ type: 'LINE', value: code, line: lineNum, column: indent + 1, indent });
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    tokens.push({ type: 'DEDENT', value: 0, line: rawLines.length, column: 1, indent: 0 });
  }
  tokens.push({ type: 'EOF', value: '', line: rawLines.length, column: 1, indent: 0 });
  return tokens;
}
