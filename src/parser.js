// Recursive-descent Spark v0.3.0 Parser (100% backward compatible with v0.2.0).
import { SparkDiagnosticError } from './diagnostics.js';
import { lexSpark, THEME_PRESETS } from './lexer.js';
import {
  createAppNode, createImportNode, createPermissionNode, createVariableNode,
  createComponentNode, createFunctionNode, createActionDefNode,
  createScreenNode, createUiNode, createActionNode
} from './ast.js';

function parseParamList(raw, tok, source, filename) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  const params = [];
  let depth = 0, current = '', quote = null;
  const parts = [];
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      current += ch;
      if (ch === '\\') { current += trimmed[++i] || ''; continue; }
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") { quote = ch; current += ch; }
      else if ('([{'.includes(ch)) { depth++; current += ch; }
      else if (')]}'.includes(ch)) { depth--; current += ch; }
      else if (ch === ',' && depth === 0) { parts.push(current.trim()); current = ''; }
      else current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  for (const part of parts) {
    const m = part.match(/^([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?(?:\s*=\s*(.+))?$/);
    if (!m) {
      throw new SparkDiagnosticError({
        message: `Invalid parameter "${part}".`,
        line: tok.line, column: tok.column, filename, source,
        suggestion: 'Use parameter names like (item, count = 1).',
        code: 'SPARK_PARSE_PARAM'
      });
    }
    params.push({ name: m[1], typeAnnotation: m[2] || null, defaultExpr: m[3]?.trim() ?? null });
  }
  return params;
}

function parseNamedArgList(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return {};
  const args = Object.create(null);
  let depth = 0, current = '', quote = null;
  const parts = [];
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      current += ch;
      if (ch === '\\') { current += trimmed[++i] || ''; continue; }
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") { quote = ch; current += ch; }
      else if ('([{'.includes(ch)) { depth++; current += ch; }
      else if (')]}'.includes(ch)) { depth--; current += ch; }
      else if (ch === ',' && depth === 0) { parts.push(current.trim()); current = ''; }
      else current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());

  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx > 0) {
      const k = part.slice(0, colonIdx).trim();
      const v = part.slice(colonIdx + 1).trim();
      args[k] = v;
    }
  }
  return args;
}

function parsePositionalArgList(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  let depth = 0, current = '', quote = null;
  const parts = [];
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      current += ch;
      if (ch === '\\') { current += trimmed[++i] || ''; continue; }
      if (ch === quote) quote = null;
    } else {
      if (ch === '"' || ch === "'") { quote = ch; current += ch; }
      else if ('([{'.includes(ch)) { depth++; current += ch; }
      else if (')]}'.includes(ch)) { depth--; current += ch; }
      else if (ch === ',' && depth === 0) { parts.push(current.trim()); current = ''; }
      else current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseFetchLine(t, tok) {
  // fetch [METHOD] <urlExpr> [body <bodyExpr>] [headers <headersExpr>] [timeout <ms>] -> <target>
  const m = t.match(/^fetch\s+(?:(GET|POST|PUT|PATCH|DELETE)\s+)?(.+?)\s*->\s*([A-Za-z_]\w*)$/);
  if (!m) return null;
  const method = m[1] || 'GET';
  const target = m[3];
  let rest = m[2].trim();
  let timeoutMs = null;
  let headersExpr = null;
  let bodyExpr = null;

  const timeoutMatch = rest.match(/\s+timeout\s+(\d+)$/);
  if (timeoutMatch) { timeoutMs = Number(timeoutMatch[1]); rest = rest.slice(0, timeoutMatch.index).trim(); }
  const headersMatch = rest.match(/\s+headers\s+(\{.+\})$/);
  if (headersMatch) { headersExpr = headersMatch[1].trim(); rest = rest.slice(0, headersMatch.index).trim(); }
  const bodyMatch = rest.match(/\s+body\s+(.+)$/);
  if (bodyMatch) { bodyExpr = bodyMatch[1].trim(); rest = rest.slice(0, bodyMatch.index).trim(); }

  return createActionNode('fetch', { method, urlExpr: rest, bodyExpr, headersExpr, timeoutMs, target }, tok);
}

function parseActionLine(tok, source, filename) {
  const t = tok.value;
  let m;
  if ((m = t.match(/^var\s+([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?\s*=\s*(.+)$/))) {
    return createActionNode('localVar', { name: m[1], typeAnnotation: m[2] || null, expr: m[3].trim() }, tok);
  }
  if ((m = t.match(/^return\s+(.+)$/))) {
    return createActionNode('return', { expr: m[1].trim() }, tok);
  }
  if (t.startsWith('fetch ')) {
    const parsedFetch = parseFetchLine(t, tok);
    if (parsedFetch) return parsedFetch;
  }
  // v0.4.0 Native Mobile APIs
  if ((m = t.match(/^capture\s+photo(?:\s+(front|rear))?\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('capturePhoto', { camera: m[1] || 'rear', target: m[2] }, tok);
  }
  if ((m = t.match(/^pick\s+photo\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('pickPhoto', { target: m[1] }, tok);
  }
  if ((m = t.match(/^capture\s+video(?:\s+(front|rear))?\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('captureVideo', { camera: m[1] || 'rear', target: m[2] }, tok);
  }
  if ((m = t.match(/^get\s+location\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('getLocation', { target: m[1] }, tok);
  }
  if ((m = t.match(/^watch\s+location\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('watchLocation', { target: m[1] }, tok);
  }
  if (t === 'stop location') return createActionNode('stopLocation', {}, tok);
  if ((m = t.match(/^notify\s+(.+?)\s+message\s+(.+)$/))) {
    return createActionNode('notifyLocal', { titleExpr: m[1].trim(), messageExpr: m[2].trim() }, tok);
  }
  if ((m = t.match(/^schedule\s+notification\s+(.+?)\s+at\s+(.+?)(?:\s+repeat\s+(hourly|daily|weekly))?$/))) {
    return createActionNode('scheduleNotification', { titleExpr: m[1].trim(), atExpr: m[2].trim(), repeat: m[3] || null }, tok);
  }
  if (t === 'cancel notifications') return createActionNode('cancelNotifications', {}, tok);
  if ((m = t.match(/^vibrate\s+(light|medium|heavy|success|warning|error|selection)$/))) {
    return createActionNode('vibrate', { style: m[1] }, tok);
  }
  if ((m = t.match(/^authenticate\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('authenticate', { reasonExpr: m[1].trim(), target: m[2] }, tok);
  }
  if ((m = t.match(/^secure\s+save\s+(.+?)\s*=\s*(.+)$/))) {
    return createActionNode('secureSave', { keyExpr: m[1].trim(), valueExpr: m[2].trim() }, tok);
  }
  if ((m = t.match(/^secure\s+read\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('secureRead', { keyExpr: m[1].trim(), target: m[2] }, tok);
  }
  if ((m = t.match(/^secure\s+delete\s+(.+)$/))) {
    return createActionNode('secureDelete', { keyExpr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^record\s+audio\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('recordAudio', { target: m[1] }, tok);
  }
  if (t === 'stop recording') return createActionNode('stopRecording', {}, tok);
  if ((m = t.match(/^play\s+audio\s+(.+)$/))) return createActionNode('playAudio', { expr: m[1].trim() }, tok);
  if (t === 'pause audio') return createActionNode('pauseAudio', {}, tok);
  if (t === 'resume audio') return createActionNode('resumeAudio', {}, tok);
  if (t === 'stop audio') return createActionNode('stopAudio', {}, tok);
  if ((m = t.match(/^write\s+file\s+(.+?)\s*=\s*(.+)$/))) {
    return createActionNode('writeFile', { pathExpr: m[1].trim(), contentExpr: m[2].trim() }, tok);
  }
  if ((m = t.match(/^read\s+file\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('readFile', { pathExpr: m[1].trim(), target: m[2] }, tok);
  }
  if ((m = t.match(/^delete\s+file\s+(.+)$/))) {
    return createActionNode('deleteFile', { pathExpr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^list\s+files\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('listFiles', { target: m[1] }, tok);
  }
  if ((m = t.match(/^get\s+device\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('getDevice', { target: m[1] }, tok);
  }
  if ((m = t.match(/^watch\s+motion(?:\s+rate\s+(\d+))?\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('watchMotion', { rateMs: Number(m[1] || 100), target: m[2] }, tok);
  }
  if (t === 'stop motion') return createActionNode('stopMotion', {}, tok);
  if ((m = t.match(/^share\s+(.+)$/))) return createActionNode('share', { expr: m[1].trim() }, tok);
  if ((m = t.match(/^copy\s+(.+)$/))) return createActionNode('copyClipboard', { expr: m[1].trim() }, tok);
  if ((m = t.match(/^read\s+clipboard\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('readClipboard', { target: m[1] }, tok);
  }
  if ((m = t.match(/^open\s+url\s+(.+)$/))) return createActionNode('openUrl', { expr: m[1].trim() }, tok);
  if ((m = t.match(/^request\s+permission\s+([A-Za-z_]\w*)\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('requestPermission', { permission: m[1], target: m[2] }, tok);
  }
  if ((m = t.match(/^check\s+capability\s+([A-Za-z_]\w*)\s*->\s*([A-Za-z_]\w*)$/))) {
    return createActionNode('checkCapability', { capability: m[1], target: m[2] }, tok);
  }
  if ((m = t.match(/^alert\s+("[^"]*"|'[^']*')\s+(.+)$/))) {
    return createActionNode('alert', { titleExpr: m[1], messageExpr: m[2].trim() }, tok);
  }
  if ((m = t.match(/^set\s+([A-Za-z_]\w*)\s+to\s+(.+)$/))) {
    return createActionNode('set', { target: m[1], expr: m[2].trim() }, tok);
  }
  if ((m = t.match(/^add\s+(.+?)\s+to\s+([A-Za-z_]\w*)$/))) {
    return createActionNode('add', { target: m[2], expr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^subtract\s+(.+?)\s+from\s+([A-Za-z_]\w*)$/))) {
    return createActionNode('subtract', { target: m[2], expr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^push\s+(.+?)\s+to\s+([A-Za-z_]\w*)$/))) {
    return createActionNode('push', { target: m[2], expr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^remove\s+(.+?)\s+from\s+([A-Za-z_]\w*)$/))) {
    return createActionNode('remove', { target: m[2], expr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^open\s+("[^"]+"|[A-Za-z_]\w*)$/))) {
    const raw = m[1];
    return createActionNode('open', { screen: raw.startsWith('"') ? raw.slice(1, -1) : raw }, tok);
  }
  if (t === 'back') return createActionNode('back', {}, tok);
  if ((m = t.match(/^toast\s+(.+)$/))) {
    return createActionNode('toast', { expr: m[1].trim() }, tok);
  }
  if ((m = t.match(/^call\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)(?:\((.*)\))?$/))) {
    return createActionNode('callAction', { name: m[1], args: parsePositionalArgList(m[2] || '') }, tok);
  }
  if ((m = t.match(/^([A-Za-z_]\w*)\s*(=|\+=|-=)\s*(.+)$/))) {
    const kind = m[2] === '=' ? 'set' : m[2] === '+=' ? 'add' : 'subtract';
    return createActionNode(kind, { target: m[1], expr: m[3].trim() }, tok);
  }
  if (/^(go|back|notify|append|remove|update)\(/.test(t)) {
    return createActionNode('raw', { raw: t }, tok);
  }
  if ((m = t.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)\((.*)\)$/))) {
    return createActionNode('callAction', { name: m[1], args: parsePositionalArgList(m[2]) }, tok);
  }

  throw new SparkDiagnosticError({
    message: `I don't recognize the action "${t}".`,
    line: tok.line, column: tok.column, filename, source,
    suggestion: 'Use actions like: set count to 0, add 1 to count, push draft to items, fetch "https://..." -> data, toast "Saved!", open Settings, or back.',
    code: 'SPARK_PARSE_ACTION'
  });
}

export function parseSpark(source, filename = '<source>', { allowModule = false } = {}) {
  const allTokens = lexSpark(source, filename);
  const tokens = allTokens.filter(t => t.type !== 'COMMENT');
  let i = 0;

  const peek = () => tokens[i] || tokens[tokens.length - 1];
  const take = () => tokens[i++];
  const fail = (message, tok, suggestion = '', code = 'SPARK_PARSE') => {
    throw new SparkDiagnosticError({
      message, line: tok?.line || 1, column: tok?.column || 1, filename, source, suggestion, code
    });
  };

  function parseActionBlock() {
    if (peek().type !== 'INDENT') {
      fail('Expected indented action lines below this line.', peek(), 'Indent the action lines by 2 spaces.', 'SPARK_PARSE_INDENT');
    }
    take(); // INDENT
    const actions = [];
    while (peek().type !== 'DEDENT' && peek().type !== 'EOF') {
      const tok = take();
      if (tok.type !== 'LINE') continue;
      let m;
      if ((m = tok.value.match(/^if\s+(.+):$/))) {
        const thenActions = parseActionBlock();
        let elseActions = [];
        if (peek().type === 'LINE' && peek().value === 'else:') {
          take();
          elseActions = parseActionBlock();
        }
        actions.push(createActionNode('if', { condition: m[1].trim(), children: thenActions, otherwise: elseActions }, tok));
      } else if (tok.value === 'try:') {
        const tryBody = parseActionBlock();
        let catchVar = 'error';
        let catchBody = [];
        if (peek().type === 'LINE' && /^catch(?:\s+([A-Za-z_]\w*))?:$/.test(peek().value)) {
          const cTok = take();
          const cm = cTok.value.match(/^catch(?:\s+([A-Za-z_]\w*))?:$/);
          catchVar = cm[1] || 'error';
          catchBody = parseActionBlock();
        } else {
          fail('A try: block must be followed by a catch error: block.', peek(), 'Add:\ncatch error:\n  toast error.message', 'SPARK_PARSE_TRY');
        }
        actions.push(createActionNode('try', { tryBody, catchVar, catchBody }, tok));
      } else if ((m = tok.value.match(/^confirm\s+(.+):$/))) {
        const confirmed = parseActionBlock();
        actions.push(createActionNode('confirm', { messageExpr: m[1].trim(), children: confirmed }, tok));
      } else {
        actions.push(parseActionLine(tok, source, filename));
      }
    }
    if (peek().type === 'DEDENT') take();
    return actions;
  }

  function parseUiBlock(screenLifecycle = null) {
    if (peek().type !== 'INDENT') {
      fail('Expected indented UI elements below this line.', peek(), 'Indent the elements inside this block by 2 spaces.', 'SPARK_PARSE_INDENT');
    }
    take(); // INDENT
    const nodes = [];
    while (peek().type !== 'DEDENT' && peek().type !== 'EOF') {
      const tok = take();
      if (tok.type !== 'LINE') continue;
      const t = tok.value;
      let m;

      if (screenLifecycle && (m = t.match(/^on\s+(appear|disappear):$/))) {
        screenLifecycle[m[1]] = parseActionBlock();
        continue;
      }

      if ((m = t.match(/^if\s+(.+):$/))) {
        const children = parseUiBlock();
        let otherwise = [];
        if (peek().type === 'LINE' && peek().value === 'else:') {
          take();
          otherwise = parseUiBlock();
        }
        nodes.push(createUiNode('if', { condition: m[1].trim(), children, otherwise }, tok));
        continue;
      }

      if ((m = t.match(/^for\s+([A-Za-z_]\w*)\s+in\s+(.+?)(?:\s+by\s+(.+?))?:$/))) {
        const children = parseUiBlock();
        nodes.push(createUiNode('for', { variable: m[1], sourceExpr: m[2].trim(), keyExpr: m[3]?.trim() || null, children }, tok));
        continue;
      }

      if ((m = t.match(/^sheet\s+(.+?)\s+when\s+([A-Za-z_]\w*):$/))) {
        const children = parseUiBlock();
        nodes.push(createUiNode('sheet', { titleExpr: m[1].trim(), bind: m[2], children }, tok));
        continue;
      }

      if ((m = t.match(/^use\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)(?:\((.*)\))?(.*)$/))) {
        const compName = m[1];
        const rawArgs = (m[2] !== undefined ? m[2] : m[3]).trim();
        nodes.push(createUiNode('use', { name: compName, args: parseNamedArgList(rawArgs) }, tok));
        continue;
      }

      if ((m = t.match(/^(card|stack|row|scroll)(?:\s+spacing\s+(\d+))?:$/))) {
        const containerType = m[1];
        const spacing = m[2] ? Number(m[2]) : (containerType === 'row' ? 10 : 12);
        const children = parseUiBlock();
        nodes.push(createUiNode(containerType, { spacing, children }, tok));
        continue;
      }

      if ((m = t.match(/^grid\s+(\d+):$/))) {
        const columns = Number(m[1]);
        const children = parseUiBlock();
        nodes.push(createUiNode('grid', { columns, spacing: 12, children }, tok));
        continue;
      }

      if ((m = t.match(/^(ghost\s+)?button\s+(.+):$/))) {
        const variant = m[1] ? 'ghost' : 'primary';
        const actions = parseActionBlock();
        nodes.push(createUiNode('button', { labelExpr: m[2].trim(), variant, actions }, tok));
        continue;
      }

      if ((m = t.match(/^search\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
        nodes.push(createUiNode('search', { placeholderExpr: m[1].trim(), bind: m[2] }, tok));
        continue;
      }
      if ((m = t.match(/^loading(?:\s+(.+))?$/))) {
        nodes.push(createUiNode('loading', { labelExpr: m[1]?.trim() || '"Loading..."' }, tok));
        continue;
      }
      if ((m = t.match(/^empty\s+("[^"]*"|'[^']*')(?:\s+(.+))?$/))) {
        nodes.push(createUiNode('empty', { titleExpr: m[1], subtitleExpr: m[2]?.trim() || '""' }, tok));
        continue;
      }

      if ((m = t.match(/^title\s+(.+)$/))) { nodes.push(createUiNode('title', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^subtitle\s+(.+)$/))) { nodes.push(createUiNode('subtitle', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^note\s+(.+)$/))) { nodes.push(createUiNode('note', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^text\s+(.+)$/))) { nodes.push(createUiNode('text', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^badge\s+(.+)$/))) { nodes.push(createUiNode('badge', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^icon\s+(.+)$/))) { nodes.push(createUiNode('icon', { expr: m[1].trim() }, tok)); continue; }
      if ((m = t.match(/^image\s+(.+)$/))) { nodes.push(createUiNode('image', { expr: m[1].trim() }, tok)); continue; }
      if (t === 'divider') { nodes.push(createUiNode('divider', {}, tok)); continue; }
      if (t === 'space' || t === 'spacer') { nodes.push(createUiNode('spacer', {}, tok)); continue; }

      if ((m = t.match(/^input\s+(.+?)\s*->\s*([A-Za-z_]\w*)(?:\s+(required))?(:)?$/))) {
        const onSubmit = m[4] ? parseActionBlock() : [];
        nodes.push(createUiNode('input', { placeholderExpr: m[1].trim(), bind: m[2], required: Boolean(m[3]), onSubmit }, tok));
        continue;
      }
      if ((m = t.match(/^notes\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
        nodes.push(createUiNode('notes', { placeholderExpr: m[1].trim(), bind: m[2] }, tok));
        continue;
      }
      if ((m = t.match(/^toggle\s+(.+?)\s*->\s*([A-Za-z_]\w*)$/))) {
        nodes.push(createUiNode('toggle', { labelExpr: m[1].trim(), bind: m[2] }, tok));
        continue;
      }
      if ((m = t.match(/^slider\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)(?:\s+step\s+(\d+(?:\.\d+)?))?\s*->\s*([A-Za-z_]\w*)$/))) {
        nodes.push(createUiNode('slider', { min: Number(m[1]), max: Number(m[2]), step: Number(m[3] || 1), bind: m[4] }, tok));
        continue;
      }
      if ((m = t.match(/^picker\s+(.+?)\s+(\[.+\])\s*->\s*([A-Za-z_]\w*)$/))) {
        nodes.push(createUiNode('picker', { labelExpr: m[1].trim(), optionsExpr: m[2].trim(), bind: m[3] }, tok));
        continue;
      }
      if ((m = t.match(/^progress\s+(.+?)\s*\/\s*(.+)$/))) {
        nodes.push(createUiNode('progress', { valueExpr: m[1].trim(), maxExpr: m[2].trim() }, tok));
        continue;
      }

      fail(
        `Unknown UI element "${t}".`,
        tok,
        'Try title, subtitle, text, note, badge, button, input, search, loading, empty, sheet, use, toggle, slider, picker, progress, card, row, grid, if, or for.',
        'SPARK_PARSE_UI'
      );
    }
    if (peek().type === 'DEDENT') take();
    return nodes;
  }

  function parseTabsBlock() {
    if (peek().type !== 'INDENT') {
      fail('Expected indented tab entries under tabs:.', peek(), 'Add:\n  tab "Home" icon "🏠" -> Home', 'SPARK_PARSE_TABS');
    }
    take(); // INDENT
    const tabList = [];
    while (peek().type !== 'DEDENT' && peek().type !== 'EOF') {
      const tok = take();
      if (tok.type !== 'LINE') continue;
      const m = tok.value.match(/^tab\s+("[^"]+"|'[^']+')\s+(?:icon\s+("[^"]+"|'[^']+')\s+)?->\s*([A-Za-z_]\w*)$/);
      if (!m) fail(`Invalid tab declaration "${tok.value}".`, tok, 'Use: tab "Home" icon "🏠" -> Home', 'SPARK_PARSE_TAB');
      tabList.push({
        label: m[1].slice(1, -1),
        icon: m[2] ? m[2].slice(1, -1) : '•',
        screen: m[3],
        line: tok.line,
        column: tok.column
      });
    }
    if (peek().type === 'DEDENT') take();
    return tabList;
  }

  if (peek().type === 'EOF') {
    fail('This Spark file is empty.', peek(), 'Start your app with: app "My App"', 'SPARK_PARSE_EMPTY');
  }

  let appName = null;
  let appLine = 1;
  let theme = { ...THEME_PRESETS['dark mint'] };
  let hasTheme = false;
  const imports = [];
  const permissions = [];
  const variables = [];
  const components = [];
  const functions = [];
  const actions = [];
  const screens = [];
  let tabs = [];
  const lifecycle = {};

  while (peek().type !== 'EOF') {
    const tok = take();
    if (tok.type !== 'LINE') {
      fail('Top-level statements cannot be indented.', tok, 'Remove leading spaces before top-level declarations.', 'SPARK_PARSE_TOPLEVEL');
    }
    const t = tok.value;
    let m;

    if ((m = t.match(/^app\s+(.+)$/))) {
      const rawName = m[1].trim();
      appName = (rawName.startsWith('"') && rawName.endsWith('"')) || (rawName.startsWith("'") && rawName.endsWith("'"))
        ? rawName.slice(1, -1)
        : rawName;
      appLine = tok.line;
      continue;
    }

    // Imports
    if ((m = t.match(/^import\s+\*\s+as\s+([A-Za-z_]\w*)\s+from\s+("[^"]+"|'[^']+')$/))) {
      imports.push(createImportNode({ kind: 'namespace', namespace: m[1], path: m[2].slice(1, -1), line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^import\s+\{([^}]+)\}\s+from\s+("[^"]+"|'[^']+')$/))) {
      const specifiers = m[1].split(',').map(s => s.trim()).filter(Boolean);
      imports.push(createImportNode({ kind: 'named', specifiers, path: m[2].slice(1, -1), line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^import\s+("[^"]+"|'[^']+')$/))) {
      imports.push(createImportNode({ kind: 'all', path: m[1].slice(1, -1), line: tok.line, column: tok.column }));
      continue;
    }

    if ((m = t.match(/^theme\s+(.+)$/))) {
      const key = m[1].trim().toLowerCase();
      if (!THEME_PRESETS[key]) fail(`Unknown theme "${m[1]}".`, tok, `Choose one of: ${Object.keys(THEME_PRESETS).join(', ')}.`, 'SPARK_PARSE_THEME');
      theme = { ...THEME_PRESETS[key] };
      hasTheme = true;
      continue;
    }
    if ((m = t.match(/^(accent|background|surface|text)\s+("#[0-9a-fA-F]{3,6}"|'#[0-9a-fA-F]{3,6}')$/))) {
      theme[m[1]] = m[2].slice(1, -1);
      hasTheme = true;
      continue;
    }
    if ((m = t.match(/^save\s+([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?\s*=\s*(.+)$/))) {
      variables.push(createVariableNode({ name: m[1], typeAnnotation: m[2] || null, expr: m[3].trim(), persistent: true, line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^var\s+([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?\s*=\s*(.+)$/))) {
      variables.push(createVariableNode({ name: m[1], typeAnnotation: m[2] || null, expr: m[3].trim(), persistent: false, line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^(export\s+)?component\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?:$/))) {
      const params = parseParamList(m[3] || '', tok, source, filename);
      const children = parseUiBlock();
      components.push(createComponentNode({ name: m[2], params, children, exported: Boolean(m[1]), filename, line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^(export\s+)?function\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?:$/))) {
      const params = parseParamList(m[3] || '', tok, source, filename);
      const body = parseActionBlock();
      functions.push(createFunctionNode({ name: m[2], params, body, exported: Boolean(m[1]), filename, line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^(export\s+)?action\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?:$/))) {
      const params = parseParamList(m[3] || '', tok, source, filename);
      const body = parseActionBlock();
      actions.push(createActionDefNode({ name: m[2], params, body, exported: Boolean(m[1]), filename, line: tok.line, column: tok.column }));
      continue;
    }
    if (t === 'tabs:') {
      tabs = parseTabsBlock();
      continue;
    }
    if ((m = t.match(/^permission\s+([A-Za-z_]\w*)\s+("[^"]+"|'[^']+')$/))) {
      permissions.push(createPermissionNode({ permission: m[1], reason: m[2].slice(1, -1), line: tok.line, column: tok.column }));
      continue;
    }
    if ((m = t.match(/^on\s+(deeplink|notification)(?:\(([A-Za-z_]\w*)\))?:$/))) {
      lifecycle[m[1]] = { param: m[2] || m[1], actions: parseActionBlock() };
      continue;
    }
    if ((m = t.match(/^on\s+(launch|foreground|background):$/))) {
      lifecycle[m[1]] = parseActionBlock();
      continue;
    }
    if ((m = t.match(/^screen\s+([A-Za-z_]\w*):$/))) {
      const screenLifecycle = {};
      const children = parseUiBlock(screenLifecycle);
      screens.push(createScreenNode({ name: m[1], children, lifecycle: screenLifecycle, line: tok.line, column: tok.column }));
      continue;
    }

    fail(
      `Unexpected top-level statement "${t}".`,
      tok,
      'Top-level lines should be: app, import, theme, save, var, component, function, action, tabs:, on launch:, or screen Name:.',
      'SPARK_PARSE_TOPLEVEL'
    );
  }

  if (!allowModule) {
    if (!appName) fail('Every Spark app must start with an app name.', tokens[0], 'Put `app "My App"` on the first line.', 'SPARK_PARSE_HEADER');
    if (!screens.length) fail('Your app needs at least one screen.', peek(), 'Add:\nscreen Home:\n  title "Hello"', 'SPARK_PARSE_NO_SCREEN');
  }

  return createAppNode({
    name: appName || filename,
    isModule: allowModule && !appName,
    theme, hasTheme, imports, permissions, variables, components, functions, actions, tabs, lifecycle, screens, filename, line: appLine
  });
}
