// Production Spark v0.3.5 -> Native iOS SwiftUI Exporter (zero MobileForge dependency).
// Supports dynamic SparkValue JSON decoding, async URLSession networking, native confirmationDialog,
// lifecycle hooks (onAppear/onDisappear/scenePhase), persistence, accessibility labels, and TabView/sheet.
import { parseSpark } from '../parser.js';
import { assertValidSpark } from '../analyzer.js';

function pascalCase(name, fallback = 'SparkApp') {
  const parts = String(name || '').match(/[A-Za-z0-9]+/g) || [];
  let joined = parts.map(p => p[0].toUpperCase() + p.slice(1)).join('');
  if (!joined || /^\d/.test(joined)) joined = fallback + joined;
  return joined;
}

function swiftName(name) {
  return String(name).replace(/\./g, '_');
}

function swiftStr(value) {
  return '"' + String(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t') + '"';
}

function translateExpr(expr) {
  return String(expr)
    .replace(/\b==\s*null\b/g, '== .null')
    .replace(/\b!=\s*null\b/g, '!= .null')
    .replace(/\blen\(/g, 'sparkLen(')
    .replace(/\btrim\(/g, 'sparkTrim(')
    .replace(/\bupper\(/g, 'sparkUpper(')
    .replace(/\blower\(/g, 'sparkLower(')
    .replace(/\bround\(/g, 'sparkRound(')
    .replace(/\bcontains\(/g, 'sparkContains(')
    .replace(/\bnumber\(/g, 'sparkNumber(')
    .replace(/\btext\(/g, 'sparkText(')
    .replace(/\bisEmpty\(/g, 'sparkIsEmpty(');
}

function swiftInterpolate(rawExpr) {
  const s = String(rawExpr).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1)
      .replaceAll('\\', '\\\\')
      .replaceAll('"', '\\"')
      .replace(/\{([^{}]+)\}/g, (_, body) => `\\(${translateExpr(body)})`);
    return `"${inner}"`;
  }
  return translateExpr(s);
}

function inferSwiftType(val, isFetchTarget = false) {
  if (isFetchTarget) return 'SparkValue';
  if (val === null || val === undefined) return 'SparkValue';
  if (typeof val === 'boolean') return 'Bool';
  if (typeof val === 'number') return Number.isInteger(val) ? 'Int' : 'Double';
  if (typeof val === 'string') return 'String';
  if (Array.isArray(val)) return val.length ? `[${inferSwiftType(val[0])}]` : '[SparkValue]';
  if (typeof val === 'object') return 'SparkValue';
  return 'String';
}

function emitSwiftLiteral(val, type) {
  if (type === 'SparkValue') {
    if (val === null || val === undefined) return '.null';
    if (typeof val === 'boolean') return `.bool(${val})`;
    if (typeof val === 'number') return `.number(${val})`;
    if (typeof val === 'string') return `.string(${swiftStr(val)})`;
    if (Array.isArray(val)) return `.array([${val.map(v => emitSwiftLiteral(v, 'SparkValue')).join(', ')}])`;
    if (typeof val === 'object') {
      const pairs = Object.entries(val).map(([k, v]) => `${swiftStr(k)}: ${emitSwiftLiteral(v, 'SparkValue')}`).join(', ');
      return `.object([${pairs}])`;
    }
    return '.null';
  }
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return swiftStr(val);
  if (Array.isArray(val)) {
    const inner = type.startsWith('[') && type.endsWith(']') ? type.slice(1, -1) : 'SparkValue';
    return `[${val.map(v => emitSwiftLiteral(v, inner)).join(', ')}]`;
  }
  return '""';
}

function collectFetchTargets(ast) {
  const targets = new Set();
  const scanActions = (acts) => {
    for (const a of acts || []) {
      if (a.type === 'fetch') targets.add(a.target);
      if (a.children) scanActions(a.children);
      if (a.otherwise) scanActions(a.otherwise);
      if (a.tryBody) scanActions(a.tryBody);
      if (a.catchBody) scanActions(a.catchBody);
    }
  };
  const scanNodes = (nodes) => {
    for (const n of nodes || []) {
      if (n.actions) scanActions(n.actions);
      if (n.onSubmit) scanActions(n.onSubmit);
      if (n.children) scanNodes(n.children);
      if (n.otherwise) scanNodes(n.otherwise);
    }
  };
  for (const a of ast.actions || []) scanActions(a.body);
  for (const c of ast.components || []) scanNodes(c.children);
  for (const h of Object.values(ast.lifecycle || {})) scanActions(h);
  for (const s of ast.screens || []) {
    scanNodes(s.children);
    for (const h of Object.values(s.lifecycle || {})) scanActions(h);
  }
  return targets;
}

function actionHasAsync(acts) {
  for (const a of acts || []) {
    if (a.type === 'fetch') return true;
    if (actionHasAsync(a.children) || actionHasAsync(a.otherwise) || actionHasAsync(a.tryBody) || actionHasAsync(a.catchBody)) return true;
  }
  return false;
}

function emitAction(act, indent, ctx) {
  const lines = [];
  if (act.type === 'localVar') {
    lines.push(`${indent}var ${act.name} = ${translateExpr(act.expr)}`);
  } else if (act.type === 'return') {
    lines.push(`${indent}return ${translateExpr(act.expr)}`);
  } else if (act.type === 'set') {
    const val = ctx.varTypes.get(act.target) === 'SparkValue' && act.expr === 'null' ? '.null' : translateExpr(act.expr);
    lines.push(`${indent}${act.target} = ${val}`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  } else if (act.type === 'add') {
    lines.push(`${indent}${act.target} += ${translateExpr(act.expr)}`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  } else if (act.type === 'subtract') {
    lines.push(`${indent}${act.target} -= ${translateExpr(act.expr)}`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  } else if (act.type === 'push') {
    lines.push(`${indent}${act.target}.append(${translateExpr(act.expr)})`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  } else if (act.type === 'remove') {
    lines.push(`${indent}if ${act.target}.indices.contains(${translateExpr(act.expr)}) { ${act.target}.remove(at: ${translateExpr(act.expr)}) }`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  } else if (act.type === 'open') {
    lines.push(`${indent}go(${swiftStr(act.screen)})`);
  } else if (act.type === 'back') {
    lines.push(`${indent}back()`);
  } else if (act.type === 'toast') {
    lines.push(`${indent}notify(${swiftInterpolate(act.expr)})`);
  } else if (act.type === 'alert') {
    lines.push(`${indent}notify(${swiftInterpolate(act.messageExpr)})`);
  } else if (act.type === 'callAction') {
    const isAsync = ctx.asyncActions.has(act.name);
    if (isAsync) {
      lines.push(`${indent}Task { await action_${swiftName(act.name)}(${act.args.map(translateExpr).join(', ')}) }`);
    } else {
      lines.push(`${indent}action_${swiftName(act.name)}(${act.args.map(translateExpr).join(', ')})`);
    }
  } else if (act.type === 'confirm') {
    lines.push(`${indent}requestConfirm(${swiftInterpolate(act.messageExpr)}) {`);
    for (const c of act.children) lines.push(...emitAction(c, indent + '  ', ctx));
    lines.push(`${indent}}`);
  } else if (act.type === 'if') {
    lines.push(`${indent}if ${translateExpr(act.condition)} {`);
    for (const c of act.children) lines.push(...emitAction(c, indent + '  ', ctx));
    if (act.otherwise?.length) {
      lines.push(`${indent}} else {`);
      for (const c of act.otherwise) lines.push(...emitAction(c, indent + '  ', ctx));
    }
    lines.push(`${indent}}`);
  } else if (act.type === 'try') {
    lines.push(`${indent}do {`);
    for (const c of act.tryBody) lines.push(...emitAction(c, indent + '  ', ctx));
    lines.push(`${indent}} catch {`);
    lines.push(`${indent}  let ${act.catchVar || 'error'} = SparkErrorInfo(message: error.localizedDescription, status: 0)`);
    for (const c of act.catchBody) lines.push(...emitAction(c, indent + '  ', ctx));
    lines.push(`${indent}}`);
  } else if (act.type === 'fetch') {
    const method = swiftStr(act.method || 'GET');
    const timeoutSec = ((act.timeoutMs || 10000) / 1000).toFixed(1);
    lines.push(`${indent}${act.target} = try await sparkFetch(method: ${method}, urlString: ${swiftInterpolate(act.urlExpr)}, timeout: ${timeoutSec})`);
    if (ctx.persistSet.has(act.target)) lines.push(`${indent}savePersistedState()`);
  }
  return lines;
}

function emitNode(n, indent, ctx) {
  const next = indent + '  ';
  const lines = [];
  switch (n.type) {
    case 'if':
      lines.push(`${indent}if ${translateExpr(n.condition)} {`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      if (n.otherwise?.length) {
        lines.push(`${indent}} else {`);
        for (const c of n.otherwise) lines.push(...emitNode(c, next, ctx));
      }
      lines.push(`${indent}}`);
      break;
    case 'for':
      lines.push(`${indent}ForEach(Array(${translateExpr(n.sourceExpr)}.enumerated()), id: \\.offset) { index, ${n.variable} in`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      lines.push(`${indent}}`);
      break;
    case 'use': {
      const comp = ctx.components.get(n.name);
      const args = (comp?.params || []).map(p => {
        const expr = Object.hasOwn(n.args || {}, p.name) ? n.args[p.name] : (p.defaultExpr ?? '""');
        return `${p.name}: String(describing: ${swiftInterpolate(expr)})`;
      }).join(', ');
      lines.push(`${indent}component_${swiftName(n.name)}(${args})`);
      break;
    }
    case 'sheet':
      lines.push(`${indent}Color.clear.frame(height: 0).sheet(isPresented: $${n.bind}) {`);
      lines.push(`${next}NavigationStack { ScrollView { VStack(alignment: .leading, spacing: 14) {`);
      for (const c of n.children) lines.push(...emitNode(c, next + '  ', ctx));
      lines.push(`${next}}.padding(20) }.navigationTitle(${swiftInterpolate(n.titleExpr)}) }`);
      lines.push(`${indent}}`);
      break;
    case 'card':
      lines.push(`${indent}VStack(alignment: .leading, spacing: ${n.spacing}) {`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      lines.push(`${indent}}.frame(maxWidth: .infinity, alignment: .leading).padding(16).background(SparkTheme.surface).clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))`);
      break;
    case 'stack':
      lines.push(`${indent}VStack(alignment: .leading, spacing: ${n.spacing}) {`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      lines.push(`${indent}}`);
      break;
    case 'row':
      lines.push(`${indent}HStack(spacing: ${n.spacing}) {`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      lines.push(`${indent}}`);
      break;
    case 'grid':
      lines.push(`${indent}LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: ${n.columns}), spacing: 12) {`);
      for (const c of n.children) lines.push(...emitNode(c, next, ctx));
      lines.push(`${indent}}`);
      break;
    case 'loading':
      lines.push(`${indent}HStack(spacing: 10) { ProgressView().tint(SparkTheme.accent); Text(${swiftInterpolate(n.labelExpr)}).foregroundStyle(SparkTheme.text.opacity(0.7)) }`);
      break;
    case 'empty':
      lines.push(`${indent}VStack(spacing: 6) { Text(${swiftInterpolate(n.titleExpr)}).font(.headline).foregroundStyle(SparkTheme.text); Text(${swiftInterpolate(n.subtitleExpr)}).font(.subheadline).foregroundStyle(SparkTheme.text.opacity(0.65)) }.frame(maxWidth: .infinity).padding(24).background(SparkTheme.surface).clipShape(RoundedRectangle(cornerRadius: 16))`);
      break;
    case 'search':
      lines.push(`${indent}TextField(${swiftInterpolate(n.placeholderExpr)}, text: $${n.bind}).padding(12).background(SparkTheme.surface).foregroundStyle(SparkTheme.text).clipShape(Capsule()).accessibilityLabel(${swiftInterpolate(n.placeholderExpr)})`);
      break;
    case 'title':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).font(.system(size: 32, weight: .bold)).foregroundStyle(SparkTheme.text)`);
      break;
    case 'subtitle':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).font(.system(size: 20, weight: .semibold)).foregroundStyle(SparkTheme.text)`);
      break;
    case 'note':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).font(.system(size: 14)).foregroundStyle(SparkTheme.text.opacity(0.65))`);
      break;
    case 'text':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).foregroundStyle(SparkTheme.text)`);
      break;
    case 'badge':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).font(.system(size: 11, weight: .semibold)).padding(.horizontal, 10).padding(.vertical, 5).background(SparkTheme.accent.opacity(0.18)).foregroundStyle(SparkTheme.accent).clipShape(Capsule())`);
      break;
    case 'icon':
      lines.push(`${indent}Text(${swiftInterpolate(n.expr)}).font(.system(size: 24))`);
      break;
    case 'divider':
      lines.push(`${indent}Divider().overlay(SparkTheme.text.opacity(0.15))`);
      break;
    case 'spacer':
      lines.push(`${indent}Spacer(minLength: 12)`);
      break;
    case 'button': {
      const hasAsync = actionHasAsync(n.actions);
      lines.push(`${indent}Button {`);
      if (hasAsync) {
        lines.push(`${next}Task {`);
        for (const a of n.actions) lines.push(...emitAction(a, next + '  ', ctx));
        lines.push(`${next}}`);
      } else {
        for (const a of n.actions) lines.push(...emitAction(a, next, ctx));
      }
      lines.push(`${indent}} label: {`);
      lines.push(`${next}Text(${swiftInterpolate(n.labelExpr)}).font(.system(size: 15, weight: .semibold)).frame(maxWidth: .infinity).padding(.vertical, 12).padding(.horizontal, 16).foregroundStyle(${n.variant === 'ghost' ? 'SparkTheme.accent' : 'SparkTheme.background'}).background(${n.variant === 'ghost' ? 'SparkTheme.surface.opacity(0.65)' : 'SparkTheme.accent'}).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))`);
      lines.push(`${indent}}.accessibilityLabel(${swiftInterpolate(n.labelExpr)})`);
      break;
    }
    case 'input': {
      const varType = ctx.varTypes.get(n.bind);
      const textBinding = varType === 'Int'
        ? `Binding(get: { String(${n.bind}) }, set: { ${n.bind} = Int($0) ?? 0 })`
        : varType === 'Double'
          ? `Binding(get: { String(${n.bind}) }, set: { ${n.bind} = Double($0) ?? 0 })`
          : `$${n.bind}`;
      lines.push(`${indent}TextField(${swiftInterpolate(n.placeholderExpr)}, text: ${textBinding}).padding(12).background(SparkTheme.surface).foregroundStyle(SparkTheme.text).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous)).accessibilityLabel(${swiftInterpolate(n.placeholderExpr)})`);
      if (n.onSubmit?.length) {
        lines.push(`${indent}  .onSubmit {`);
        for (const a of n.onSubmit) lines.push(...emitAction(a, next + '  ', ctx));
        lines.push(`${indent}  }`);
      }
      break;
    }
    case 'notes':
      lines.push(`${indent}TextEditor(text: $${n.bind}).scrollContentBackground(.hidden).frame(minHeight: 100).padding(10).background(SparkTheme.surface).foregroundStyle(SparkTheme.text).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))`);
      break;
    case 'toggle':
      lines.push(`${indent}Toggle(${swiftInterpolate(n.labelExpr)}, isOn: $${n.bind}).tint(SparkTheme.accent).foregroundStyle(SparkTheme.text)`);
      break;
    case 'slider': {
      const bind = ctx.varTypes.get(n.bind) === 'Int'
        ? `Binding(get: { Double(${n.bind}) }, set: { ${n.bind} = Int($0.rounded()) })`
        : `$${n.bind}`;
      lines.push(`${indent}Slider(value: ${bind}, in: Double(${n.min})...Double(${n.max}), step: Double(${n.step})).tint(SparkTheme.accent)`);
      break;
    }
    case 'picker':
      lines.push(`${indent}Picker(${swiftInterpolate(n.labelExpr)}, selection: $${n.bind}) { ForEach(${translateExpr(n.optionsExpr)}, id: \\.self) { opt in Text(String(describing: opt)).tag(opt) } }.tint(SparkTheme.accent)`);
      break;
    case 'progress':
      lines.push(`${indent}ProgressView(value: min(max(Double(${translateExpr(n.valueExpr)}), 0), Double(${translateExpr(n.maxExpr)})), total: max(1, Double(${translateExpr(n.maxExpr)}))).tint(SparkTheme.accent)`);
      break;
    case 'image':
      lines.push(`${indent}AsyncImage(url: URL(string: ${swiftInterpolate(n.expr)})) { img in img.resizable().aspectRatio(contentMode: .fill) } placeholder: { RoundedRectangle(cornerRadius: 12).fill(SparkTheme.surface) }.frame(height: 180).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))`);
      break;
  }
  return lines;
}

export function exportSparkIos(source, { ast: preResolvedAst = null, filename = 'main.spark', bundleId = '', deploymentTarget = '16.0' } = {}) {
  const ast = preResolvedAst || parseSpark(source, filename);
  const analysis = assertValidSpark(ast, source || '');
  const structName = pascalCase(ast.name, 'SparkApp');
  const slug = structName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'sparkapp';
  const cleanBundleId = bundleId || `com.spark.${slug}`;

  const fetchTargets = collectFetchTargets(ast);
  const asyncActions = new Set((ast.actions || []).filter(a => actionHasAsync(a.body)).map(a => a.name));
  const varTypes = new Map();
  const persistSet = new Set();
  for (const v of ast.variables || []) {
    varTypes.set(v.name, inferSwiftType(analysis.initialState[v.name], fetchTargets.has(v.name)));
    if (v.persistent) persistSet.add(v.name);
  }
  const components = new Map((ast.components || []).map(c => [c.name, c]));
  const diagnostics = [];
  const ctx = { varTypes, persistSet, components, asyncActions, diagnostics, filename: ast.filename || filename };

  const stateProps = (ast.variables || []).map(v =>
    `  @State private var ${v.name}: ${varTypes.get(v.name)} = ${emitSwiftLiteral(analysis.initialState[v.name], varTypes.get(v.name))}`
  ).join('\n');

  const saveLines = [...persistSet].map(k =>
    `    if let data = try? JSONEncoder().encode(${k}) { UserDefaults.standard.set(data, forKey: "spark.${structName}.${k}") }`
  ).join('\n');
  const loadLines = [...persistSet].map(k =>
    `    if let data = UserDefaults.standard.data(forKey: "spark.${structName}.${k}"), let val = try? JSONDecoder().decode(${varTypes.get(k)}.self, from: data) { ${k} = val }`
  ).join('\n');

  const launchLines = (ast.lifecycle?.launch || []).flatMap(a => emitAction(a, '      ', ctx)).join('\n');
  const fgLines = (ast.lifecycle?.foreground || []).flatMap(a => emitAction(a, '      ', ctx)).join('\n');
  const bgLines = (ast.lifecycle?.background || []).flatMap(a => emitAction(a, '      ', ctx)).join('\n');

  const actionMethods = (ast.actions || []).map(a => {
    const isAsync = asyncActions.has(a.name);
    const params = a.params.map(p => `_ ${p.name}: String${p.defaultExpr !== null ? ` = ${translateExpr(p.defaultExpr)}` : ''}`).join(', ');
    const body = a.body.flatMap(s => emitAction(s, '    ', ctx)).join('\n');
    return `  @MainActor\n  private func action_${swiftName(a.name)}(${params})${isAsync ? ' async' : ''} {\n${body}\n  }`;
  }).join('\n\n');

  const componentMethods = (ast.components || []).map(c => {
    const params = c.params.map(p => `${p.name}: String`).join(', ');
    const body = c.children.flatMap(n => emitNode(n, '    ', ctx)).join('\n');
    return `  @ViewBuilder\n  private func component_${swiftName(c.name)}(${params}) -> some View {\n${body}\n  }`;
  }).join('\n\n');

  const screenCases = (ast.screens || []).map(s => {
    const body = s.children.flatMap(n => emitNode(n, '              ', ctx)).join('\n');
    const appear = (s.lifecycle?.appear || []).flatMap(a => emitAction(a, '                ', ctx)).join('\n');
    const disappear = (s.lifecycle?.disappear || []).flatMap(a => emitAction(a, '                ', ctx)).join('\n');
    const mods = (appear ? `\n              .onAppear {\n${appear}\n              }` : '') +
      (disappear ? `\n              .onDisappear {\n${disappear}\n              }` : '');
    return `            case ${swiftStr(s.name)}:\n              VStack(alignment: .leading, spacing: 16) {\n${body}\n              }${mods}`;
  }).join('\n');

  const hasTabs = (ast.tabs || []).length > 0;
  const tabViewBody = hasTabs
    ? `      TabView(selection: $currentScreen) {\n${ast.tabs.map(t => {
        const scr = ast.screens.find(s => s.name === t.screen);
        const body = (scr?.children || []).flatMap(n => emitNode(n, '            ', ctx)).join('\n');
        return `        ScrollView { VStack(alignment: .leading, spacing: 16) {\n${body}\n        }.padding(20) }\n        .tabItem { Text(${swiftStr(`${t.icon} ${t.label}`)}) }\n        .tag(${swiftStr(t.screen)})`;
      }).join('\n')}\n      }`
    : `      ScrollView {\n        VStack(alignment: .leading, spacing: 16) {\n          switch currentScreen {\n${screenCases}\n            default: Text("Unknown screen")\n          }\n        }.padding(20)\n      }`;

  const appSwift = `// Generated by Spark Compiler v0.3.5
import SwiftUI

@main
struct ${structName}App: App {
  var body: some Scene {
    WindowGroup { ContentView() }
  }
}
`;

  const contentViewSwift = `// Generated by Spark Compiler v0.3.5
import SwiftUI

enum SparkTheme {
  static let accent = Color(hex: ${swiftStr(ast.theme.accent)})
  static let background = Color(hex: ${swiftStr(ast.theme.background)})
  static let surface = Color(hex: ${swiftStr(ast.theme.surface)})
  static let text = Color(hex: ${swiftStr(ast.theme.text)})
}

struct SparkErrorInfo {
  let message: String
  let status: Int
}

@dynamicMemberLookup
enum SparkValue: Codable, Equatable, CustomStringConvertible {
  case null
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([SparkValue])
  case object([String: SparkValue])

  subscript(dynamicMember member: String) -> SparkValue {
    if case .object(let dict) = self { return dict[member] ?? .null }
    return .null
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if c.decodeNil() { self = .null }
    else if let b = try? c.decode(Bool.self) { self = .bool(b) }
    else if let n = try? c.decode(Double.self) { self = .number(n) }
    else if let s = try? c.decode(String.self) { self = .string(s) }
    else if let a = try? c.decode([SparkValue].self) { self = .array(a) }
    else if let o = try? c.decode([String: SparkValue].self) { self = .object(o) }
    else { self = .null }
  }

  func encode(to encoder: Encoder) throws {
    var c = encoder.singleValueContainer()
    switch self {
    case .null: try c.encodeNil()
    case .bool(let b): try c.encode(b)
    case .number(let n): try c.encode(n)
    case .string(let s): try c.encode(s)
    case .array(let a): try c.encode(a)
    case .object(let o): try c.encode(o)
    }
  }

  var description: String {
    switch self {
    case .null: return ""
    case .bool(let b): return b ? "true" : "false"
    case .number(let n): return n.rounded() == n ? String(Int64(n)) : String(n)
    case .string(let s): return s
    case .array(let a): return "[\\(a.map(\\.description).joined(separator: ", "))]"
    case .object(let o): return "{\\(o.map { "\\($0.key): \\($0.value.description)" }.joined(separator: ", "))}"
    }
  }
}

final class SparkRedirectGuard: NSObject, URLSessionTaskDelegate {
  private let allowedHosts: Set<String>?
  private var hops = 0
  private let sensitiveHeaders: Set<String> = ["authorization", "cookie", "proxy-authorization", "x-api-key"]

  init(allowedHosts: [String]?) {
    if let allowedHosts, !allowedHosts.isEmpty, !allowedHosts.contains("*") {
      self.allowedHosts = Set(allowedHosts)
    } else {
      self.allowedHosts = nil
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    hops += 1
    guard hops <= 5, let nextUrl = request.url, ["http", "https"].contains(nextUrl.scheme?.lowercased() ?? "") else {
      completionHandler(nil); return
    }
    if let allowed = allowedHosts, let host = nextUrl.host, !allowed.contains(host) {
      completionHandler(nil); return
    }
    var cleanReq = request
    if let orig = task.originalRequest?.url, orig.host != nextUrl.host || orig.scheme != nextUrl.scheme || orig.port != nextUrl.port {
      if let fields = cleanReq.allHTTPHeaderFields {
        for key in fields.keys where sensitiveHeaders.contains(key.lowercased()) {
          cleanReq.setValue(nil, forHTTPHeaderField: key)
        }
      }
    }
    completionHandler(cleanReq)
  }
}

func sparkFetch(method: String, urlString: String, timeout: TimeInterval = 10, allowedHosts: [String]? = nil) async throws -> SparkValue {
  guard let url = URL(string: urlString), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { throw URLError(.badURL) }
  if let allowed = allowedHosts, !allowed.isEmpty, !allowed.contains("*"), let host = url.host, !allowed.contains(host) {
    throw URLError(.noPermissionsToReadFile)
  }
  var req = URLRequest(url: url)
  req.httpMethod = method
  req.timeoutInterval = timeout
  let delegate = SparkRedirectGuard(allowedHosts: allowedHosts)
  let session = URLSession(configuration: .ephemeral, delegate: delegate, delegateQueue: nil)
  defer { session.finishTasksAndInvalidate() }
  let (data, response) = try await session.data(for: req)
  if data.count > 5 * 1024 * 1024 { throw URLError(.dataLengthExceedsMaximum) }
  if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
    throw URLError(.badServerResponse)
  }
  if let decoded = try? JSONDecoder().decode(SparkValue.self, from: data) { return decoded }
  return .string(String(data: data, encoding: .utf8) ?? "")
}

struct ContentView: View {
  @Environment(\\.scenePhase) private var scenePhase
  @State private var currentScreen: String = ${swiftStr(ast.screens[0].name)}
  @State private var history: [String] = []
  @State private var toastMessage: String? = nil
  @State private var showConfirm: Bool = false
  @State private var confirmTitle: String = ""
  @State private var confirmAction: (() -> Void)? = nil
${stateProps}

  var body: some View {
    ZStack(alignment: .bottom) {
      SparkTheme.background.ignoresSafeArea()
${tabViewBody}
      if let toast = toastMessage {
        Text(toast).font(.system(size: 14, weight: .semibold)).padding(.horizontal, 16).padding(.vertical, 10)
          .background(SparkTheme.surface).foregroundStyle(SparkTheme.text).clipShape(Capsule()).padding(.bottom, 20)
      }
    }
    .preferredColorScheme(.dark)
    .confirmationDialog(confirmTitle, isPresented: $showConfirm, titleVisibility: .visible) {
      Button("Confirm", role: .destructive) { confirmAction?() }
      Button("Cancel", role: .cancel) {}
    }
    .onAppear {
      loadPersistedState()
${launchLines || '      // No launch lifecycle actions'}
    }
    .onChange(of: scenePhase) { phase in
      if phase == .active {
${fgLines || '        // No foreground actions'}
      } else if phase == .background {
${bgLines || '        // No background actions'}
      }
    }
  }

  private func go(_ screen: String) { history.append(currentScreen); currentScreen = screen }
  private func back() { if let prev = history.popLast() { currentScreen = prev } }
  private func requestConfirm(_ title: String, action: @escaping () -> Void) {
    confirmTitle = title; confirmAction = action; showConfirm = true
  }
  private func notify(_ msg: String) {
    withAnimation { toastMessage = msg }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) { if toastMessage == msg { withAnimation { toastMessage = nil } } }
  }
  private func savePersistedState() {
${saveLines || '    // No persisted variables'}
  }
  private func loadPersistedState() {
${loadLines || '    // No persisted variables'}
  }
${actionMethods ? '\n' + actionMethods + '\n' : ''}${componentMethods ? '\n' + componentMethods + '\n' : ''}}

func sparkLen<T: Collection>(_ v: T) -> Int { v.count }
func sparkTrim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
func sparkUpper(_ s: String) -> String { s.uppercased() }
func sparkLower(_ s: String) -> String { s.lowercased() }
func sparkRound(_ v: Int, _ digits: Int = 0) -> Int { v }
func sparkRound(_ v: Double, _ digits: Int = 0) -> Double { let f = pow(10.0, Double(digits)); return (v * f).rounded() / f }
func sparkContains(_ s: String, _ sub: String) -> Bool { s.contains(sub) }
func sparkContains<T: Equatable>(_ arr: [T], _ item: T) -> Bool { arr.contains(item) }
func sparkNumber(_ s: String) -> Double { Double(s.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0 }
func sparkText<T>(_ v: T) -> String { String(describing: v) }
func sparkIsEmpty(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

extension Color {
  init(hex: String) {
    let c = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var n: UInt64 = 0; Scanner(string: c).scanHexInt64(&n)
    let r = (n >> 16) & 0xFF, g = (n >> 8) & 0xFF, b = n & 0xFF
    self.init(.sRGB, red: Double(r)/255, green: Double(g)/255, blue: Double(b)/255, opacity: 1)
  }
}
`;

  const projectYml = `name: ${structName}
options:
  deploymentTarget:
    iOS: "${deploymentTarget}"
targets:
  ${structName}:
    type: application
    platform: iOS
    sources:
      - Sources
    settings:
      base:
        PRODUCT_BUNDLE_IDENTIFIER: ${cleanBundleId}
        INFOPLIST_KEY_CFBundleDisplayName: ${swiftStr(ast.name)}
        GENERATE_INFOPLIST_FILE: YES
        SWIFT_VERSION: "5.9"
`;

  return {
    ast,
    structName,
    diagnostics,
    files: {
      [`Sources/${structName}App.swift`]: appSwift,
      'Sources/ContentView.swift': contentViewSwift,
      'project.yml': projectYml,
      'main.spark': source || ''
    }
  };
}
