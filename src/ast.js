// Formal Spark AST schema (v3 — Spark v0.4.0, backward compatible with v0.2/v0.3).
export const SPARK_AST_VERSION = 3;

export function createAppNode({
  name,
  isModule = false,
  theme,
  hasTheme,
  imports = [],
  permissions = [],
  variables = [],
  components = [],
  functions = [],
  actions = [],
  tabs = [],
  lifecycle = {},
  screens = [],
  filename = '<source>',
  line = 1
}) {
  return {
    astVersion: SPARK_AST_VERSION,
    kind: isModule ? 'Module' : 'App',
    name,
    isModule,
    theme,
    hasTheme,
    imports,
    permissions,
    variables,
    components,
    functions,
    actions,
    tabs,
    lifecycle,
    screens,
    filename,
    line
  };
}

export function createPermissionNode({ permission, reason, line, column }) {
  return { kind: 'Permission', permission, reason, line, column };
}

export function createImportNode({ kind, specifiers = [], namespace = null, path: importPath, line, column }) {
  return { kind: 'Import', importKind: kind, specifiers, namespace, path: importPath, line, column };
}

export function createVariableNode({ name, typeAnnotation = null, expr, persistent, line, column }) {
  return { kind: 'Variable', name, typeAnnotation, expr, persistent, line, column };
}

export function createComponentNode({ name, params = [], children = [], exported = false, filename = '<source>', line, column }) {
  return { kind: 'Component', name, params, children, exported, filename, line, column };
}

export function createFunctionNode({ name, params = [], body = [], exported = false, filename = '<source>', line, column }) {
  return { kind: 'Function', name, params, body, exported, filename, line, column };
}

export function createActionDefNode({ name, params = [], body = [], exported = false, filename = '<source>', line, column }) {
  return { kind: 'ActionDef', name, params, body, exported, filename, line, column };
}

export function createScreenNode({ name, children = [], lifecycle = {}, line, column }) {
  return { kind: 'Screen', name, children, lifecycle, line, column };
}

export function createUiNode(type, props = {}, loc = {}) {
  return {
    kind: 'UiNode',
    type,
    ...props,
    line: loc.line || 1,
    column: loc.column || 1
  };
}

export function createActionNode(type, props = {}, loc = {}) {
  return {
    kind: 'Action',
    type,
    ...props,
    line: loc.line || 1,
    column: loc.column || 1
  };
}
