// Independent headless Spark v0.3.0 Runtime — supports functions, components,
// reusable actions, lexical scoping, lifecycle hooks, and async HTTP fetch with try/catch.
import { evalSparkExpr, interpolateSpark } from './stdlib.js';
import { safeSparkFetch } from './network.js';

export class SparkRuntime {
  constructor(ast, { storage = null, fetchImpl = null, networkPermissions = null, onConfirm = null, onAlert = null } = {}) {
    this.ast = ast;
    this.storage = storage;
    this.fetchImpl = fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    this.networkPermissions = networkPermissions || { allowedHosts: null, timeoutMs: 10000 };
    this.onConfirm = onConfirm || (() => true);
    this.onAlert = onAlert || null;

    this.validScreens = new Set((ast.screens || []).map(s => s.name));
    this.functions = Object.create(null);
    for (const fn of ast.functions || []) this.functions[fn.name] = fn;
    this.components = Object.create(null);
    for (const c of ast.components || []) this.components[c.name] = c;
    this.actions = Object.create(null);
    for (const a of ast.actions || []) this.actions[a.name] = a;

    this.state = Object.create(null);
    this.route = ast.screens[0].name;
    this.history = [];
    this.toasts = [];
    this.alerts = [];
    this.activeControllers = new Set();
    this.reset({ clearStorage: false });
  }

  eval(expr, locals = {}, stateOverride = null) {
    return evalSparkExpr(expr, stateOverride || this.state, locals, this.functions);
  }

  interpolate(text, locals = {}, stateOverride = null) {
    return interpolateSpark(text, stateOverride || this.state, locals, this.functions);
  }

  reset({ clearStorage = true } = {}) {
    this.cancelRequests();
    const next = Object.create(null);
    for (const v of this.ast.variables || []) {
      next[v.name] = evalSparkExpr(v.expr, next, {}, this.functions);
    }
    if (!clearStorage && this.storage) {
      for (const v of this.ast.variables || []) {
        if (v.persistent && Object.hasOwn(this.storage, v.name)) {
          next[v.name] = structuredClone(this.storage[v.name]);
        }
      }
    } else if (clearStorage && this.storage) {
      for (const v of this.ast.variables || []) {
        if (v.persistent) delete this.storage[v.name];
      }
    }
    this.state = next;
    this.route = this.ast.screens[0].name;
    this.history = [];
    this.toasts = [];
    this.alerts = [];
  }

  cancelRequests() {
    for (const ctrl of this.activeControllers) {
      try { ctrl.abort(); } catch {}
    }
    this.activeControllers.clear();
  }

  persistState() {
    if (!this.storage) return;
    for (const v of this.ast.variables || []) {
      if (v.persistent) this.storage[v.name] = structuredClone(this.state[v.name]);
    }
  }

  setState(key, value) {
    if (!Object.hasOwn(this.state, key)) throw new Error(`Unknown variable "${key}".`);
    this.state[key] = value;
    this.persistState();
  }

  getScreen(name = this.route) {
    return (this.ast.screens || []).find(s => s.name === name) || null;
  }

  async launch() {
    if (this.ast.lifecycle?.launch?.length) await this.executeActionsAsync(this.ast.lifecycle.launch);
    const screen = this.getScreen(this.route);
    if (screen?.lifecycle?.appear?.length) await this.executeActionsAsync(screen.lifecycle.appear);
  }

  async foreground() {
    if (this.ast.lifecycle?.foreground?.length) await this.executeActionsAsync(this.ast.lifecycle.foreground);
  }

  async background() {
    if (this.ast.lifecycle?.background?.length) await this.executeActionsAsync(this.ast.lifecycle.background);
  }

  go(screenName) {
    if (!this.validScreens.has(screenName)) throw new Error(`Screen "${screenName}" does not exist.`);
    const prevScreen = this.getScreen(this.route);
    if (prevScreen?.lifecycle?.disappear?.length) this.executeActions(prevScreen.lifecycle.disappear);
    this.history.push(this.route);
    this.route = screenName;
    const nextScreen = this.getScreen(this.route);
    if (nextScreen?.lifecycle?.appear?.length) this.executeActions(nextScreen.lifecycle.appear);
  }

  async goAsync(screenName) {
    if (!this.validScreens.has(screenName)) throw new Error(`Screen "${screenName}" does not exist.`);
    const prevScreen = this.getScreen(this.route);
    if (prevScreen?.lifecycle?.disappear?.length) await this.executeActionsAsync(prevScreen.lifecycle.disappear);
    this.history.push(this.route);
    this.route = screenName;
    const nextScreen = this.getScreen(this.route);
    if (nextScreen?.lifecycle?.appear?.length) await this.executeActionsAsync(nextScreen.lifecycle.appear);
  }

  back() {
    if (!this.history.length) throw new Error('No previous screen in navigation history.');
    const prevScreen = this.getScreen(this.route);
    if (prevScreen?.lifecycle?.disappear?.length) this.executeActions(prevScreen.lifecycle.disappear);
    this.route = this.history.pop();
    const nextScreen = this.getScreen(this.route);
    if (nextScreen?.lifecycle?.appear?.length) this.executeActions(nextScreen.lifecycle.appear);
  }

  async performFetch(act, stateObj, locals) {
    const rawUrl = this.interpolate(String(evalSparkExpr(act.urlExpr, stateObj, locals, this.functions)), locals, stateObj);
    const headers = {};
    if (act.headersExpr) {
      const hObj = evalSparkExpr(act.headersExpr, stateObj, locals, this.functions);
      if (hObj && typeof hObj === 'object') {
        for (const [k, v] of Object.entries(hObj)) headers[k] = String(v);
      }
    }
    let body = undefined;
    if (act.bodyExpr) {
      const bodyVal = evalSparkExpr(act.bodyExpr, stateObj, locals, this.functions);
      body = typeof bodyVal === 'string' ? bodyVal : JSON.stringify(bodyVal);
      if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = 'application/json';
      }
    }
    return safeSparkFetch({
      fetchImpl: this.fetchImpl,
      url: rawUrl,
      method: act.method || 'GET',
      headers,
      body,
      timeoutMs: act.timeoutMs || this.networkPermissions?.timeoutMs || 10000,
      allowedHosts: this.networkPermissions?.allowedHosts,
      controllers: this.activeControllers
    });
  }

  // Synchronous atomic execution (v0.2 compatible; throws if fetch is encountered synchronously).
  executeActions(actions, locals = {}) {
    const draft = structuredClone(this.state);
    const effects = [];
    let steps = 0;

    const run = (block, scope, callDepth) => {
      if (callDepth > 30) throw new Error('Action recursion limit (30) exceeded.');
      const localScope = { ...scope };
      for (const act of block || []) {
        if (++steps > 1000) throw new Error('Action exceeded 1,000 steps.');
        if (act.type === 'localVar') {
          localScope[act.name] = evalSparkExpr(act.expr, draft, localScope, this.functions);
        } else if (act.type === 'set') {
          const val = evalSparkExpr(act.expr, draft, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(draft, act.target)) localScope[act.target] = val;
          else draft[act.target] = val;
        } else if (act.type === 'add') {
          const val = evalSparkExpr(act.expr, draft, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(draft, act.target)) localScope[act.target] += val;
          else draft[act.target] = draft[act.target] + val;
        } else if (act.type === 'subtract') {
          const val = evalSparkExpr(act.expr, draft, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(draft, act.target)) localScope[act.target] -= val;
          else draft[act.target] = draft[act.target] - val;
        } else if (act.type === 'push') {
          if (!Array.isArray(draft[act.target])) throw new Error(`"${act.target}" must be a list.`);
          if (draft[act.target].length >= 10000) throw new Error('Lists are limited to 10,000 items.');
          const val = evalSparkExpr(act.expr, draft, localScope, this.functions);
          draft[act.target].push(typeof val === 'string' ? interpolateSpark(val, draft, localScope, this.functions) : val);
        } else if (act.type === 'remove') {
          if (!Array.isArray(draft[act.target])) throw new Error(`"${act.target}" must be a list.`);
          const idx = evalSparkExpr(act.expr, draft, localScope, this.functions);
          if (!Number.isInteger(idx) || idx < 0 || idx >= draft[act.target].length) throw new Error('Index out of bounds.');
          draft[act.target].splice(idx, 1);
        } else if (act.type === 'open') {
          if (!this.validScreens.has(act.screen)) throw new Error(`Screen "${act.screen}" does not exist.`);
          effects.push(['open', act.screen]);
        } else if (act.type === 'back') {
          effects.push(['back']);
        } else if (act.type === 'toast') {
          const val = evalSparkExpr(act.expr, draft, localScope, this.functions);
          effects.push(['toast', interpolateSpark(val, draft, localScope, this.functions)]);
        } else if (act.type === 'alert') {
          const title = interpolateSpark(evalSparkExpr(act.titleExpr, draft, localScope, this.functions), draft, localScope, this.functions);
          const msg = interpolateSpark(evalSparkExpr(act.messageExpr, draft, localScope, this.functions), draft, localScope, this.functions);
          effects.push(['alert', { title, message: msg }]);
        } else if (act.type === 'confirm') {
          const msg = interpolateSpark(evalSparkExpr(act.messageExpr, draft, localScope, this.functions), draft, localScope, this.functions);
          if (this.onConfirm(msg)) run(act.children, localScope, callDepth);
        } else if (act.type === 'if') {
          const cond = evalSparkExpr(act.condition, draft, localScope, this.functions);
          run(cond ? act.children : act.otherwise, localScope, callDepth);
        } else if (act.type === 'try') {
          try {
            run(act.tryBody, localScope, callDepth);
          } catch (err) {
            run(act.catchBody, { ...localScope, [act.catchVar || 'error']: { message: err.message, status: err.status || 0, code: err.code || 'ERROR' } }, callDepth);
          }
        } else if (act.type === 'callAction') {
          const def = this.actions[act.name];
          if (!def) throw new Error(`Unknown action "${act.name}".`);
          const nextScope = {};
          for (let i = 0; i < def.params.length; i++) {
            const p = def.params[i];
            if (i < act.args.length) nextScope[p.name] = evalSparkExpr(act.args[i], draft, localScope, this.functions);
            else if (p.defaultExpr !== null) nextScope[p.name] = evalSparkExpr(p.defaultExpr, draft, nextScope, this.functions);
            else throw new Error(`Action "${def.name}" requires argument "${p.name}".`);
          }
          run(def.body, nextScope, callDepth + 1);
        } else if (act.type === 'fetch') {
          throw new Error('fetch requires async execution (use executeActionsAsync / clickButtonAsync).');
        }
      }
    };

    run(actions, locals, 0);
    this.state = draft;
    this.persistState();
    for (const [kind, val] of effects) {
      if (kind === 'open') this.go(val);
      else if (kind === 'back') this.back();
      else if (kind === 'toast') this.toasts.push(val);
      else if (kind === 'alert') { this.alerts.push(val); this.onAlert?.(val); }
    }
  }

  // Asynchronous execution supporting `fetch`, `try`/`catch`, and progressive state updates (e.g. loading = true -> fetch -> loading = false).
  async executeActionsAsync(actions, locals = {}) {
    let steps = 0;
    const run = async (block, scope, callDepth) => {
      if (callDepth > 30) throw new Error('Action recursion limit (30) exceeded.');
      const localScope = { ...scope };
      for (const act of block || []) {
        if (++steps > 1000) throw new Error('Action exceeded 1,000 steps.');
        if (act.type === 'localVar') {
          localScope[act.name] = evalSparkExpr(act.expr, this.state, localScope, this.functions);
        } else if (act.type === 'set') {
          const val = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(this.state, act.target)) localScope[act.target] = val;
          else { this.state[act.target] = val; this.persistState(); }
        } else if (act.type === 'add') {
          const val = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(this.state, act.target)) localScope[act.target] += val;
          else { this.state[act.target] = this.state[act.target] + val; this.persistState(); }
        } else if (act.type === 'subtract') {
          const val = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(this.state, act.target)) localScope[act.target] -= val;
          else { this.state[act.target] = this.state[act.target] - val; this.persistState(); }
        } else if (act.type === 'push') {
          if (!Array.isArray(this.state[act.target])) throw new Error(`"${act.target}" must be a list.`);
          const val = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          this.state[act.target].push(typeof val === 'string' ? interpolateSpark(val, this.state, localScope, this.functions) : val);
          this.persistState();
        } else if (act.type === 'remove') {
          if (!Array.isArray(this.state[act.target])) throw new Error(`"${act.target}" must be a list.`);
          const idx = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          if (!Number.isInteger(idx) || idx < 0 || idx >= this.state[act.target].length) throw new Error('Index out of bounds.');
          this.state[act.target].splice(idx, 1);
          this.persistState();
        } else if (act.type === 'open') {
          await this.goAsync(act.screen);
        } else if (act.type === 'back') {
          this.back();
        } else if (act.type === 'toast') {
          const val = evalSparkExpr(act.expr, this.state, localScope, this.functions);
          this.toasts.push(interpolateSpark(val, this.state, localScope, this.functions));
        } else if (act.type === 'alert') {
          const title = interpolateSpark(evalSparkExpr(act.titleExpr, this.state, localScope, this.functions), this.state, localScope, this.functions);
          const msg = interpolateSpark(evalSparkExpr(act.messageExpr, this.state, localScope, this.functions), this.state, localScope, this.functions);
          this.alerts.push({ title, message: msg });
          this.onAlert?.({ title, message: msg });
        } else if (act.type === 'confirm') {
          const msg = interpolateSpark(evalSparkExpr(act.messageExpr, this.state, localScope, this.functions), this.state, localScope, this.functions);
          if (await this.onConfirm(msg)) await run(act.children, localScope, callDepth);
        } else if (act.type === 'if') {
          const cond = evalSparkExpr(act.condition, this.state, localScope, this.functions);
          await run(cond ? act.children : act.otherwise, localScope, callDepth);
        } else if (act.type === 'try') {
          try {
            await run(act.tryBody, localScope, callDepth);
          } catch (err) {
            await run(act.catchBody, { ...localScope, [act.catchVar || 'error']: { message: err.message, status: err.status || 0, code: err.code || 'ERROR' } }, callDepth);
          }
        } else if (act.type === 'callAction') {
          const def = this.actions[act.name];
          if (!def) throw new Error(`Unknown action "${act.name}".`);
          const nextScope = {};
          for (let i = 0; i < def.params.length; i++) {
            const p = def.params[i];
            if (i < act.args.length) nextScope[p.name] = evalSparkExpr(act.args[i], this.state, localScope, this.functions);
            else if (p.defaultExpr !== null) nextScope[p.name] = evalSparkExpr(p.defaultExpr, this.state, nextScope, this.functions);
            else throw new Error(`Action "${def.name}" requires argument "${p.name}".`);
          }
          await run(def.body, nextScope, callDepth + 1);
        } else if (act.type === 'fetch') {
          const data = await this.performFetch(act, this.state, localScope);
          if (Object.hasOwn(localScope, act.target) && !Object.hasOwn(this.state, act.target)) localScope[act.target] = data;
          else { this.state[act.target] = data; this.persistState(); }
        }
      }
    };
    await run(actions, locals, 0);
  }

  async callActionAsync(name, args = []) {
    const def = this.actions[name];
    if (!def) throw new Error(`Unknown action "${name}".`);
    const scope = {};
    for (let i = 0; i < def.params.length; i++) {
      const p = def.params[i];
      if (i < args.length) scope[p.name] = args[i];
      else if (p.defaultExpr !== null) scope[p.name] = evalSparkExpr(p.defaultExpr, this.state, scope, this.functions);
      else throw new Error(`Action "${def.name}" requires argument "${p.name}".`);
    }
    await this.executeActionsAsync(def.body, scope);
  }

  expandComponentScope(useNode, callerLocals) {
    const def = this.components[useNode.name];
    if (!def) return null;
    const compLocals = {};
    for (const p of def.params) {
      if (Object.hasOwn(useNode.args || {}, p.name)) {
        compLocals[p.name] = evalSparkExpr(useNode.args[p.name], this.state, callerLocals, this.functions);
      } else if (p.defaultExpr !== null) {
        compLocals[p.name] = evalSparkExpr(p.defaultExpr, this.state, compLocals, this.functions);
      }
    }
    return { def, compLocals };
  }

  findInteractive(predicate) {
    const screen = this.getScreen(this.route);
    const visit = (nodes, locals, depth) => {
      if (depth > 20) throw new Error('Component expansion depth limit (20) exceeded.');
      for (const n of nodes || []) {
        if (predicate(n, locals)) return { node: n, locals };
        if (n.type === 'if') {
          const cond = evalSparkExpr(n.condition, this.state, locals, this.functions);
          const found = visit(cond ? n.children : n.otherwise, locals, depth);
          if (found) return found;
        } else if (n.type === 'for') {
          const list = evalSparkExpr(n.sourceExpr, this.state, locals, this.functions);
          if (Array.isArray(list)) {
            for (let i = 0; i < list.length; i++) {
              const found = visit(n.children, { ...locals, [n.variable]: list[i], index: i }, depth);
              if (found) return found;
            }
          }
        } else if (n.type === 'sheet') {
          if (this.state[n.bind]) {
            const found = visit(n.children, locals, depth);
            if (found) return found;
          }
        } else if (n.type === 'use') {
          const expanded = this.expandComponentScope(n, locals);
          if (expanded) {
            const found = visit(expanded.def.children, expanded.compLocals, depth + 1);
            if (found) return found;
          }
        } else if (n.children?.length) {
          const found = visit(n.children, locals, depth);
          if (found) return found;
        }
      }
      return null;
    };
    return visit(screen?.children || [], {}, 0);
  }

  clickButton(label) {
    const match = this.findInteractive((n, locals) => {
      if (n.type !== 'button') return false;
      const rendered = this.interpolate(evalSparkExpr(n.labelExpr, this.state, locals, this.functions), locals);
      return rendered === label;
    });
    if (!match) throw new Error(`Button "${label}" not found on screen "${this.route}".`);
    this.executeActions(match.node.actions, match.locals);
  }

  async clickButtonAsync(label) {
    const match = this.findInteractive((n, locals) => {
      if (n.type !== 'button') return false;
      const rendered = this.interpolate(evalSparkExpr(n.labelExpr, this.state, locals, this.functions), locals);
      return rendered === label;
    });
    if (!match) throw new Error(`Button "${label}" not found on screen "${this.route}".`);
    await this.executeActionsAsync(match.node.actions, match.locals);
  }

  submitInput(placeholder) {
    const match = this.findInteractive((n, locals) => {
      if (n.type !== 'input') return false;
      const rendered = this.interpolate(evalSparkExpr(n.placeholderExpr, this.state, locals, this.functions), locals);
      return rendered === placeholder;
    });
    if (!match) throw new Error(`Input "${placeholder}" not found on screen "${this.route}".`);
    if (match.node.onSubmit?.length) this.executeActions(match.node.onSubmit, match.locals);
  }

  getVisibleText() {
    const out = [];
    const screen = this.getScreen(this.route);
    const visit = (nodes, locals, depth) => {
      if (depth > 20) return;
      for (const n of nodes || []) {
        if (['title', 'subtitle', 'text', 'note', 'badge'].includes(n.type)) {
          out.push(this.interpolate(evalSparkExpr(n.expr, this.state, locals, this.functions), locals));
        } else if (n.type === 'loading') {
          out.push(this.interpolate(evalSparkExpr(n.labelExpr, this.state, locals, this.functions), locals));
        } else if (n.type === 'empty') {
          out.push(this.interpolate(evalSparkExpr(n.titleExpr, this.state, locals, this.functions), locals));
        } else if (n.type === 'if') {
          const cond = evalSparkExpr(n.condition, this.state, locals, this.functions);
          visit(cond ? n.children : n.otherwise, locals, depth);
        } else if (n.type === 'for') {
          const list = evalSparkExpr(n.sourceExpr, this.state, locals, this.functions);
          if (Array.isArray(list)) {
            for (let i = 0; i < list.length; i++) visit(n.children, { ...locals, [n.variable]: list[i], index: i }, depth);
          }
        } else if (n.type === 'sheet') {
          if (this.state[n.bind]) visit(n.children, locals, depth);
        } else if (n.type === 'use') {
          const expanded = this.expandComponentScope(n, locals);
          if (expanded) visit(expanded.def.children, expanded.compLocals, depth + 1);
        } else if (n.children?.length) {
          visit(n.children, locals, depth);
        }
      }
    };
    visit(screen?.children || [], {}, 0);
    return out;
  }

  snapshot() {
    return {
      route: this.route,
      history: [...this.history],
      state: structuredClone(this.state),
      toasts: [...this.toasts],
      alerts: [...this.alerts]
    };
  }
}
