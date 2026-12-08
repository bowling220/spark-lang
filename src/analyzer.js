// Semantic Analyzer for Spark v0.3.0 — cross-file validation, type checks,
// component recursion detection, action/function arity checks, and security guards.
import { SparkDiagnosticError, createDiagnostic } from './diagnostics.js';
import { RESERVED_KEYWORDS } from './lexer.js';
import { evalSparkExpr } from './stdlib.js';
import { PERMISSION_TYPES } from './capabilities.js';

const VALID_TYPES = new Set(['number', 'text', 'bool', 'list', 'record']);
const SECRET_PATTERNS = [/\bsk_live_[A-Za-z0-9]{12,}/, /\bghp_[A-Za-z0-9]{20,}/, /\bAKIA[0-9A-Z]{16}\b/];

function valueMatchesType(value, typeName) {
  switch (typeName) {
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'text': return typeof value === 'string';
    case 'bool': return typeof value === 'boolean';
    case 'list': return Array.isArray(value);
    case 'record': return value !== null && typeof value === 'object' && !Array.isArray(value);
    default: return true;
  }
}

export function analyzeSpark(ast, source = '') {
  const errors = [];
  const warnings = [];
  const defaultFilename = ast.filename || '<source>';

  const addError = (message, node, suggestion = '', code = 'SPARK_SEMANTIC') => {
    errors.push(createDiagnostic('error', {
      message,
      line: node?.line || 1,
      column: node?.column || 1,
      filename: node?.filename || defaultFilename,
      suggestion,
      code
    }));
  };

  const addWarning = (message, node, suggestion = '', code = 'SPARK_WARN') => {
    warnings.push(createDiagnostic('warning', {
      message,
      line: node?.line || 1,
      column: node?.column || 1,
      filename: node?.filename || defaultFilename,
      suggestion,
      code
    }));
  };

  // Security scan for hardcoded private API keys in source
  if (typeof source === 'string') {
    const lines = source.split('\n');
    for (let idx = 0; idx < lines.length; idx++) {
      for (const pat of SECRET_PATTERNS) {
        if (pat.test(lines[idx])) {
          addError(
            'Detected a possible hardcoded private API key in client source code.',
            { line: idx + 1, column: 1, filename: defaultFilename },
            'Never embed private API keys in client apps. Proxy sensitive calls through a backend server.',
            'SPARK_SEC_SECRET'
          );
        }
      }
    }
  }

  // Validate permission declarations
  const declaredPermissions = new Set();
  for (const perm of ast.permissions || []) {
    if (!PERMISSION_TYPES.has(perm.permission)) {
      addError(
        `Unknown permission "${perm.permission}".`,
        perm,
        `Valid permissions: ${[...PERMISSION_TYPES].join(', ')}.`,
        'SPARK_SEM_PERMISSION'
      );
    } else {
      declaredPermissions.add(perm.permission);
    }
  }

  // Register functions, components, and actions
  const functionMap = Object.create(null);
  for (const fn of ast.functions || []) {
    if (Object.hasOwn(functionMap, fn.name)) {
      addError(`Function "${fn.name}" is already declared.`, fn, 'Rename or remove the duplicate function.', 'SPARK_SEM_DUP_FN');
    } else {
      functionMap[fn.name] = fn;
    }
  }

  const componentMap = Object.create(null);
  for (const comp of ast.components || []) {
    if (Object.hasOwn(componentMap, comp.name)) {
      addError(`Component "${comp.name}" is already declared.`, comp, 'Rename or remove the duplicate component.', 'SPARK_SEM_DUP_COMP');
    } else {
      componentMap[comp.name] = comp;
    }
  }

  const actionMap = Object.create(null);
  for (const act of ast.actions || []) {
    if (Object.hasOwn(actionMap, act.name)) {
      addError(`Action "${act.name}" is already declared.`, act, 'Rename or remove the duplicate action.', 'SPARK_SEM_DUP_ACTION');
    } else {
      actionMap[act.name] = act;
    }
  }

  // Validate variables & optional type annotations
  const declaredVars = new Map();
  const initialState = Object.create(null);
  for (const v of ast.variables || []) {
    if (RESERVED_KEYWORDS.has(v.name)) {
      addError(`"${v.name}" is a reserved Spark keyword and cannot be used as a variable name.`, v, `Choose a different name like my_${v.name}.`, 'SPARK_SEM_RESERVED');
      continue;
    }
    if (declaredVars.has(v.name)) {
      addError(`Variable "${v.name}" is already declared.`, v, `Rename or remove the duplicate declaration of "${v.name}".`, 'SPARK_SEM_DUP_VAR');
      continue;
    }
    if (v.typeAnnotation && !VALID_TYPES.has(v.typeAnnotation)) {
      addError(`Unknown type annotation "${v.typeAnnotation}" on "${v.name}".`, v, `Use one of: ${[...VALID_TYPES].join(', ')}.`, 'SPARK_SEM_TYPE');
    }
    declaredVars.set(v.name, v);
    try {
      const val = evalSparkExpr(v.expr, initialState, {}, functionMap);
      initialState[v.name] = val;
      if (v.typeAnnotation && VALID_TYPES.has(v.typeAnnotation) && !valueMatchesType(val, v.typeAnnotation)) {
        addError(
          `Variable "${v.name}" is annotated as ${v.typeAnnotation}, but its initial value does not match.`,
          v,
          `Update the initial value or change the type annotation.`,
          'SPARK_SEM_TYPE_MISMATCH'
        );
      }
    } catch (err) {
      addError(`Invalid initial value for "${v.name}": ${err.message}`, v, 'Check that strings are quoted and referenced variables are declared earlier.', 'SPARK_SEM_INIT');
    }
  }

  // Validate screens & tabs
  const screenNames = new Set();
  for (const screen of ast.screens || []) {
    if (screenNames.has(screen.name)) {
      addError(`Screen "${screen.name}" is already defined.`, screen, 'Give each screen a unique name.', 'SPARK_SEM_DUP_SCREEN');
    }
    screenNames.add(screen.name);
  }

  for (const tab of ast.tabs || []) {
    if (!screenNames.has(tab.screen)) {
      addError(`Tab "${tab.label}" points to unknown screen "${tab.screen}".`, tab, `Available screens: ${[...screenNames].join(', ')}.`, 'SPARK_SEM_UNKNOWN_SCREEN');
    }
  }

  // Detect recursive component cycles
  const checkComponentCycle = (name, stack) => {
    const comp = componentMap[name];
    if (!comp) return;
    const visit = (nodes) => {
      for (const n of nodes || []) {
        if (n.type === 'use') {
          if (stack.includes(n.name)) {
            addError(
              `Recursive component expansion detected: ${[...stack, n.name].join(' -> ')}.`,
              n,
              'Remove the circular `use` reference between these components.',
              'SPARK_SEM_COMP_CYCLE'
            );
          } else if (componentMap[n.name]) {
            checkComponentCycle(n.name, [...stack, n.name]);
          }
        }
        if (n.children?.length) visit(n.children);
        if (n.otherwise?.length) visit(n.otherwise);
      }
    };
    visit(comp.children);
  };
  for (const compName of Object.keys(componentMap)) checkComponentCycle(compName, [compName]);

  const checkActions = (actions, localNames = new Set()) => {
    const scoped = new Set(localNames);
    for (const act of actions || []) {
      if (act.type === 'localVar') {
        scoped.add(act.name);
      } else if (['set', 'add', 'subtract', 'push', 'remove'].includes(act.type)) {
        if (!declaredVars.has(act.target) && !scoped.has(act.target)) {
          addError(
            `Variable "${act.target}" is not declared.`,
            act,
            `Add \`var ${act.target} = 0\` or \`save ${act.target} = 0\` near the top of your app.`,
            'SPARK_SEM_UNDECLARED_VAR'
          );
        }
      } else if (act.type === 'fetch') {
        if (!declaredVars.has(act.target) && !scoped.has(act.target)) {
          addError(`fetch target "${act.target}" is not declared.`, act, `Declare \`var ${act.target} = null\` near the top of your app.`, 'SPARK_SEM_UNDECLARED_VAR');
        }
      } else if ([
        'capturePhoto', 'pickPhoto', 'captureVideo', 'getLocation', 'watchLocation',
        'authenticate', 'secureRead', 'recordAudio', 'readFile', 'listFiles',
        'getDevice', 'watchMotion', 'readClipboard', 'requestPermission', 'checkCapability'
      ].includes(act.type)) {
        if (!declaredVars.has(act.target) && !scoped.has(act.target)) {
          addError(`Target variable "${act.target}" is not declared.`, act, `Declare \`var ${act.target} = null\` near the top of your app.`, 'SPARK_SEM_UNDECLARED_VAR');
        }
        const neededPerm = {
          capturePhoto: 'camera', captureVideo: 'camera', pickPhoto: 'photos',
          getLocation: 'location', watchLocation: 'location',
          recordAudio: 'microphone', authenticate: 'biometrics', watchMotion: 'motion'
        }[act.type];
        if (neededPerm && !declaredPermissions.has(neededPerm)) {
          addWarning(
            `Action "${act.type}" uses ${neededPerm} without a \`permission ${neededPerm} "..."\` declaration.`,
            act,
            `Add \`permission ${neededPerm} "Explain why your app needs ${neededPerm}"\` near the top of your app.`,
            'SPARK_WARN_MISSING_PERMISSION'
          );
        }
      } else if (act.type === 'open') {
        if (!screenNames.has(act.screen)) {
          addError(`Screen "${act.screen}" does not exist.`, act, `Available screens: ${[...screenNames].join(', ')}.`, 'SPARK_SEM_UNKNOWN_SCREEN');
        }
      } else if (act.type === 'callAction') {
        const target = actionMap[act.name];
        if (!target) {
          addError(`Action "${act.name}" is not declared.`, act, `Define it with \`action ${act.name}:\` or import it from a module.`, 'SPARK_SEM_UNKNOWN_ACTION');
        } else if (act.args.length > target.params.length) {
          addError(`Action "${act.name}" takes at most ${target.params.length} argument(s), got ${act.args.length}.`, act, '', 'SPARK_SEM_ACTION_ARITY');
        }
      } else if (act.type === 'if') {
        checkActions(act.children, scoped);
        checkActions(act.otherwise, scoped);
      } else if (act.type === 'try') {
        checkActions(act.tryBody, scoped);
        const catchScope = new Set(scoped);
        catchScope.add(act.catchVar || 'error');
        checkActions(act.catchBody, catchScope);
      } else if (act.type === 'confirm') {
        checkActions(act.children, scoped);
      }
    }
  };

  const checkNodes = (nodes, localNames = new Set()) => {
    for (const node of nodes || []) {
      if (['input', 'notes', 'toggle', 'slider', 'picker', 'search', 'sheet'].includes(node.type)) {
        if (!declaredVars.has(node.bind) && !localNames.has(node.bind)) {
          addError(
            `Control "${node.type}" binds to undeclared variable "${node.bind}".`,
            node,
            `Declare it near the top of your app with: var ${node.bind} = ""`,
            'SPARK_SEM_UNDECLARED_BIND'
          );
        }
      }
      if (node.type === 'use') {
        const comp = componentMap[node.name];
        if (!comp) {
          addError(`Component "${node.name}" is not defined.`, node, `Define \`component ${node.name}:\` or import it from another .spark file.`, 'SPARK_SEM_UNKNOWN_COMP');
        } else {
          const validParams = new Set(comp.params.map(p => p.name));
          for (const argName of Object.keys(node.args || {})) {
            if (!validParams.has(argName)) {
              addError(`Component "${node.name}" does not have a parameter named "${argName}".`, node, `Valid parameters: ${[...validParams].join(', ') || 'none'}.`, 'SPARK_SEM_COMP_ARG');
            }
          }
          for (const p of comp.params) {
            if (p.defaultExpr === null && !Object.hasOwn(node.args || {}, p.name)) {
              addError(`Component "${node.name}" requires argument "${p.name}".`, node, `Pass it like: use ${node.name}(${p.name}: ...)`, 'SPARK_SEM_COMP_ARG');
            }
          }
        }
      }
      if (node.type === 'slider' && node.min >= node.max) {
        addError(`Slider minimum (${node.min}) must be less than maximum (${node.max}).`, node, `Use e.g.: slider 0 to 100 -> ${node.bind}`, 'SPARK_SEM_SLIDER');
      }
      if (node.type === 'grid' && (node.columns < 1 || node.columns > 6)) {
        addError(`Grid columns must be between 1 and 6 (found ${node.columns}).`, node, 'Use e.g.: grid 2:', 'SPARK_SEM_GRID');
      }
      if (node.type === 'button') checkActions(node.actions, localNames);
      if (node.type === 'input' && node.onSubmit?.length) checkActions(node.onSubmit, localNames);
      if (node.type === 'for') {
        const loopScope = new Set(localNames);
        loopScope.add(node.variable);
        loopScope.add('index');
        checkNodes(node.children, loopScope);
      } else {
        if (node.children?.length) checkNodes(node.children, localNames);
        if (node.otherwise?.length) checkNodes(node.otherwise, localNames);
      }
    }
  };

  for (const act of ast.actions || []) {
    checkActions(act.body, new Set(act.params.map(p => p.name)));
  }
  for (const comp of ast.components || []) {
    checkNodes(comp.children, new Set(comp.params.map(p => p.name)));
  }
  for (const [key, hook] of Object.entries(ast.lifecycle || {})) {
    if (Array.isArray(hook)) checkActions(hook);
    else if (hook?.actions) checkActions(hook.actions, new Set([hook.param || key]));
  }
  for (const screen of ast.screens || []) {
    if (!screen.children.length) {
      addWarning(`Screen "${screen.name}" has no UI elements.`, screen, 'Add at least a title or text element inside this screen.', 'SPARK_WARN_EMPTY_SCREEN');
    }
    for (const hook of Object.values(screen.lifecycle || {})) checkActions(hook);
    checkNodes(screen.children);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    initialState,
    summary: {
      name: ast.name,
      screens: (ast.screens || []).map(s => s.name),
      tabs: (ast.tabs || []).map(t => t.label),
      variables: (ast.variables || []).map(v => ({ name: v.name, persistent: v.persistent, type: v.typeAnnotation })),
      components: Object.keys(componentMap),
      functions: Object.keys(functionMap),
      actions: Object.keys(actionMap)
    }
  };
}

export function assertValidSpark(ast, source = '') {
  const analysis = analyzeSpark(ast, source);
  if (!analysis.ok) {
    const first = analysis.errors[0];
    throw new SparkDiagnosticError({
      message: first.message,
      line: first.line,
      column: first.column,
      filename: first.filename,
      source,
      suggestion: first.suggestion,
      code: first.code
    });
  }
  return analysis;
}
