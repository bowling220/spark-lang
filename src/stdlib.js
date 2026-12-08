// Spark v0.3.0 Standard Library & deterministic expression evaluator (supports user-defined pure functions, no eval, no DOM).

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const PRECEDENCE = { '||': 1, '&&': 2, '==': 3, '!=': 3, '>': 4, '<': 4, '>=': 4, '<=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };

function makeUuid() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export const SPARK_BUILTINS = {
  // v0.2 core built-ins
  len(args) {
    if (args.length !== 1) throw new Error('len() expects 1 argument.');
    const v = args[0];
    if (typeof v !== 'string' && !Array.isArray(v)) throw new Error('len() needs text or a list.');
    return v.length;
  },
  trim(args) {
    if (args.length !== 1 || typeof args[0] !== 'string') throw new Error('trim() needs 1 text argument.');
    return args[0].trim();
  },
  upper(args) {
    if (args.length !== 1 || typeof args[0] !== 'string') throw new Error('upper() needs 1 text argument.');
    return args[0].toUpperCase();
  },
  lower(args) {
    if (args.length !== 1 || typeof args[0] !== 'string') throw new Error('lower() needs 1 text argument.');
    return args[0].toLowerCase();
  },
  round(args) {
    if (args.length < 1 || args.length > 2) throw new Error('round() expects 1 or 2 arguments.');
    const n = Number(args[0]);
    const digits = args[1] ?? 0;
    if (!Number.isFinite(n)) throw new Error('round() needs a finite number.');
    if (!Number.isInteger(digits) || digits < 0 || digits > 10) throw new Error('round() precision must be 0 to 10.');
    return Number(n.toFixed(digits));
  },
  min(args) {
    if (!args.length) throw new Error('min() needs at least 1 number.');
    return Math.min(...args.map(Number));
  },
  max(args) {
    if (!args.length) throw new Error('max() needs at least 1 number.');
    return Math.max(...args.map(Number));
  },
  contains(args) {
    if (args.length !== 2) throw new Error('contains() expects 2 arguments.');
    if (typeof args[0] !== 'string' && !Array.isArray(args[0])) throw new Error('contains() first argument must be text or a list.');
    return args[0].includes(args[1]);
  },
  number(args) {
    if (args.length !== 1) throw new Error('number() expects 1 argument.');
    const n = Number(args[0]);
    if (!Number.isFinite(n)) throw new Error(`number() could not convert "${args[0]}" to a number.`);
    return n;
  },
  text(args) {
    if (args.length !== 1) throw new Error('text() expects 1 argument.');
    return args[0] && typeof args[0] === 'object' ? JSON.stringify(args[0]) : String(args[0] ?? '');
  },

  // v0.3 List operations
  filterBy(args) {
    if (args.length !== 3 || !Array.isArray(args[0])) throw new Error('filterBy(list, field, value) expects a list, field name, and value.');
    const [list, field, val] = args;
    return list.filter(item => item && typeof item === 'object' && item[field] === val);
  },
  searchBy(args) {
    if (args.length !== 3 || !Array.isArray(args[0])) throw new Error('searchBy(list, field, query) expects a list, field name, and search text.');
    const [list, field, query] = args;
    const q = String(query ?? '').trim().toLowerCase();
    if (!q) return [...list];
    return list.filter(item => {
      const target = item && typeof item === 'object' ? item[field] : item;
      return String(target ?? '').toLowerCase().includes(q);
    });
  },
  sortBy(args) {
    if (args.length < 2 || args.length > 3 || !Array.isArray(args[0])) throw new Error('sortBy(list, field, dir?) expects a list and field name.');
    const [list, field, dir = 'asc'] = args;
    const factor = String(dir).toLowerCase() === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => {
      const av = a && typeof a === 'object' ? a[field] : a;
      const bv = b && typeof b === 'object' ? b[field] : b;
      if (av === bv) return 0;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * factor;
      return String(av ?? '').localeCompare(String(bv ?? '')) * factor;
    });
  },
  mapField(args) {
    if (args.length !== 2 || !Array.isArray(args[0])) throw new Error('mapField(list, field) expects a list and field name.');
    const [list, field] = args;
    return list.map(item => (item && typeof item === 'object' ? item[field] : null));
  },
  sumBy(args) {
    if (args.length < 1 || args.length > 2 || !Array.isArray(args[0])) throw new Error('sumBy(list, field?) expects a list.');
    const [list, field] = args;
    return list.reduce((acc, item) => {
      const n = Number(field ? (item && typeof item === 'object' ? item[field] : 0) : item);
      return acc + (Number.isFinite(n) ? n : 0);
    }, 0);
  },
  first(args) {
    if (args.length !== 1 || !Array.isArray(args[0])) throw new Error('first(list) expects a list.');
    return args[0].length ? args[0][0] : null;
  },
  last(args) {
    if (args.length !== 1 || !Array.isArray(args[0])) throw new Error('last(list) expects a list.');
    return args[0].length ? args[0][args[0].length - 1] : null;
  },
  slice(args) {
    if (args.length < 2 || args.length > 3) throw new Error('slice(listOrText, start, end?) expects 2 or 3 arguments.');
    const [target, start, end] = args;
    if (!Array.isArray(target) && typeof target !== 'string') throw new Error('slice() needs text or a list.');
    return end === undefined ? target.slice(Number(start)) : target.slice(Number(start), Number(end));
  },
  join(args) {
    if (args.length < 1 || args.length > 2 || !Array.isArray(args[0])) throw new Error('join(list, separator?) expects a list.');
    return args[0].map(x => String(x ?? '')).join(args[1] === undefined ? ', ' : String(args[1]));
  },

  // v0.3 Record helpers
  setField(args) {
    if (args.length !== 3 || !args[0] || typeof args[0] !== 'object' || Array.isArray(args[0])) throw new Error('setField(record, key, value) expects a record.');
    const key = String(args[1]);
    if (FORBIDDEN.has(key)) throw new Error('Reserved property name.');
    return { ...args[0], [key]: args[2] };
  },
  merge(args) {
    if (args.length !== 2 || typeof args[0] !== 'object' || typeof args[1] !== 'object') throw new Error('merge(recordA, recordB) expects two records.');
    const out = Object.create(null);
    for (const [k, v] of Object.entries(args[0] || {})) if (!FORBIDDEN.has(k)) out[k] = v;
    for (const [k, v] of Object.entries(args[1] || {})) if (!FORBIDDEN.has(k)) out[k] = v;
    return out;
  },
  keys(args) {
    if (args.length !== 1 || !args[0] || typeof args[0] !== 'object' || Array.isArray(args[0])) throw new Error('keys(record) expects a record.');
    return Object.keys(args[0]);
  },

  // v0.3 Text helpers
  split(args) {
    if (args.length !== 2) throw new Error('split(text, separator) expects 2 arguments.');
    return String(args[0]).split(String(args[1]));
  },
  replace(args) {
    if (args.length !== 3) throw new Error('replace(text, find, replacement) expects 3 arguments.');
    return String(args[0]).replaceAll(String(args[1]), String(args[2]));
  },
  startsWith(args) {
    if (args.length !== 2) throw new Error('startsWith(text, prefix) expects 2 arguments.');
    return String(args[0]).startsWith(String(args[1]));
  },
  endsWith(args) {
    if (args.length !== 2) throw new Error('endsWith(text, suffix) expects 2 arguments.');
    return String(args[0]).endsWith(String(args[1]));
  },

  // v0.3 Math helpers
  abs(args) {
    if (args.length !== 1) throw new Error('abs(number) expects 1 argument.');
    return Math.abs(Number(args[0]));
  },
  floor(args) {
    if (args.length !== 1) throw new Error('floor(number) expects 1 argument.');
    return Math.floor(Number(args[0]));
  },
  ceil(args) {
    if (args.length !== 1) throw new Error('ceil(number) expects 1 argument.');
    return Math.ceil(Number(args[0]));
  },
  clamp(args) {
    if (args.length !== 3) throw new Error('clamp(value, min, max) expects 3 arguments.');
    return Math.min(Math.max(Number(args[0]), Number(args[1])), Number(args[2]));
  },

  // v0.3 Date & Time
  now() { return Date.now(); },
  today() { return new Date().toISOString().slice(0, 10); },
  formatDate(args) {
    const d = args.length ? new Date(args[0]) : new Date();
    if (Number.isNaN(d.getTime())) throw new Error('formatDate() received an invalid date.');
    return d.toISOString().slice(0, 10);
  },

  // v0.3 JSON
  jsonEncode(args) {
    if (args.length !== 1) throw new Error('jsonEncode(value) expects 1 argument.');
    return JSON.stringify(args[0]);
  },
  jsonDecode(args) {
    if (args.length !== 1 || typeof args[0] !== 'string') throw new Error('jsonDecode(text) expects JSON text.');
    return JSON.parse(args[0], (k, v) => (FORBIDDEN.has(k) ? undefined : v));
  },

  // v0.3 IDs & Validation
  uuid() { return makeUuid(); },
  isEmail(args) {
    if (args.length !== 1) throw new Error('isEmail(text) expects 1 argument.');
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(args[0] ?? '').trim());
  },
  isUrl(args) {
    if (args.length !== 1) throw new Error('isUrl(text) expects 1 argument.');
    try { const u = new URL(String(args[0] ?? '').trim()); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
  },
  isEmpty(args) {
    if (args.length !== 1) throw new Error('isEmpty(value) expects 1 argument.');
    const v = args[0];
    if (v === null || v === undefined) return true;
    if (typeof v === 'string') return v.trim().length === 0;
    if (Array.isArray(v)) return v.length === 0;
    if (typeof v === 'object') return Object.keys(v).length === 0;
    return false;
  },
  // v0.4 Geospatial Haversine distance in kilometers
  distanceKm(args) {
    if (args.length !== 4) throw new Error('distanceKm(lat1, lon1, lat2, lon2) expects 4 numbers.');
    const [lat1, lon1, lat2, lon2] = args.map(Number);
    const toRad = d => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Number((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(3));
  }
};

function tokenizeExpr(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"' || c === "'") {
      const q = src[i++];
      let val = '';
      let closed = false;
      while (i < src.length) {
        const x = src[i++];
        if (x === q) { closed = true; break; }
        if (x === '\\' && i < src.length) {
          const e = src[i++];
          val += ({ n: '\n', t: '\t', r: '\r' })[e] ?? e;
        } else val += x;
      }
      if (!closed) throw new Error('Unclosed string in expression.');
      out.push({ type: 'string', value: val });
      continue;
    }
    if (/\d/.test(c)) {
      let val = '';
      while (i < src.length && /\d/.test(src[i])) val += src[i++];
      if (src[i] === '.' && /\d/.test(src[i + 1] || '')) {
        val += src[i++];
        while (i < src.length && /\d/.test(src[i])) val += src[i++];
      }
      out.push({ type: 'number', value: Number(val) });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let val = '';
      while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) val += src[i++];
      out.push({ type: 'id', value: val });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) {
      out.push({ type: two, value: two });
      i += 2;
      continue;
    }
    if ('{}[]():,+-*/%!<>.'.includes(c)) {
      out.push({ type: c, value: c });
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${c}" in expression.`);
  }
  out.push({ type: 'eof', value: '' });
  return out;
}

export function runPureFunction(fnDef, argValues, state, functions, callDepth = 0) {
  if (callDepth > 30) throw new Error(`Function "${fnDef.name}" exceeded maximum recursion depth (30).`);
  const localScope = Object.create(null);
  for (let i = 0; i < fnDef.params.length; i++) {
    const p = fnDef.params[i];
    if (i < argValues.length) {
      localScope[p.name] = argValues[i];
    } else if (p.defaultExpr !== null && p.defaultExpr !== undefined) {
      localScope[p.name] = evalSparkExpr(p.defaultExpr, state, localScope, functions, callDepth + 1);
    } else {
      throw new Error(`Function "${fnDef.name}" requires argument "${p.name}".`);
    }
  }
  let steps = 0;
  function execBlock(stmts) {
    for (const stmt of stmts || []) {
      if (++steps > 1000) throw new Error(`Function "${fnDef.name}" exceeded execution limit (1,000 steps).`);
      if (stmt.type === 'localVar') {
        localScope[stmt.name] = evalSparkExpr(stmt.expr, state, localScope, functions, callDepth + 1);
      } else if (stmt.type === 'set') {
        if (!Object.hasOwn(localScope, stmt.target)) throw new Error(`Pure function "${fnDef.name}" cannot mutate app state "${stmt.target}".`);
        localScope[stmt.target] = evalSparkExpr(stmt.expr, state, localScope, functions, callDepth + 1);
      } else if (stmt.type === 'return') {
        return { returned: true, value: evalSparkExpr(stmt.expr, state, localScope, functions, callDepth + 1) };
      } else if (stmt.type === 'if') {
        const cond = evalSparkExpr(stmt.condition, state, localScope, functions, callDepth + 1);
        const res = execBlock(cond ? stmt.children : stmt.otherwise);
        if (res.returned) return res;
      }
    }
    return { returned: false, value: null };
  }
  return execBlock(fnDef.body).value;
}

export function evalSparkExpr(exprStr, state, locals = {}, functions = {}, callDepth = 0) {
  if (callDepth > 60) throw new Error('Expression evaluation depth exceeded.');
  const tokens = tokenizeExpr(String(exprStr));
  let idx = 0;
  const peek = () => tokens[idx];
  const take = () => tokens[idx++];
  const eat = t => (peek().type === t ? take() : null);
  const expect = t => { if (peek().type !== t) throw new Error(`Expected "${t}" in expression.`); return take(); };

  function invokeByName(fnName, args) {
    if (Object.hasOwn(SPARK_BUILTINS, fnName)) return SPARK_BUILTINS[fnName](args);
    if (functions && Object.hasOwn(functions, fnName)) {
      return runPureFunction(functions[fnName], args, state, functions, callDepth + 1);
    }
    throw new Error(`Unknown function "${fnName}".`);
  }

  function parseArgs() {
    const args = [];
    if (peek().type !== ')') {
      do { args.push(parseExpr()); } while (eat(','));
    }
    expect(')');
    return args;
  }

  function parseExpr(minPrec = 0) {
    const tok = take();
    let left;
    if (tok.type === 'number' || tok.type === 'string') left = tok.value;
    else if (tok.type === 'id' && ['true', 'false', 'null'].includes(tok.value)) {
      left = tok.value === 'true' ? true : tok.value === 'false' ? false : null;
    } else if (tok.type === 'id') {
      if (FORBIDDEN.has(tok.value)) throw new Error('Reserved identifier.');
      // Check namespaced function call e.g. MathUtil.total(...)
      if (peek().type === '.' && tokens[idx + 1]?.type === 'id' && tokens[idx + 2]?.type === '(') {
        const nsName = tok.value;
        take(); // .
        const memberName = take().value;
        take(); // (
        const args = parseArgs();
        const qualified = `${nsName}.${memberName}`;
        left = invokeByName(qualified, args);
      } else if (eat('(')) {
        left = invokeByName(tok.value, parseArgs());
      } else if (Object.hasOwn(locals, tok.value)) left = locals[tok.value];
      else if (Object.hasOwn(state, tok.value)) left = state[tok.value];
      else throw new Error(`Unknown variable "${tok.value}".`);
    } else if (tok.type === '(') {
      left = parseExpr();
      expect(')');
    } else if (tok.type === '!' || tok.type === '-') {
      const v = parseExpr(7);
      left = tok.type === '!' ? !v : -v;
    } else if (tok.type === '[') {
      const arr = [];
      if (peek().type !== ']') {
        do { arr.push(parseExpr()); } while (eat(','));
      }
      expect(']');
      left = arr;
    } else if (tok.type === '{') {
      const obj = Object.create(null);
      if (peek().type !== '}') {
        do {
          const kTok = take();
          const key = kTok.type === 'string' || kTok.type === 'id' ? kTok.value : null;
          if (!key || FORBIDDEN.has(key)) throw new Error('Invalid record property name.');
          expect(':');
          obj[key] = parseExpr();
        } while (eat(','));
      }
      expect('}');
      left = obj;
    } else {
      throw new Error(`Unexpected token "${tok.value}" in expression.`);
    }

    while (true) {
      if (eat('.')) {
        const prop = expect('id').value;
        if (FORBIDDEN.has(prop)) throw new Error('Reserved property.');
        if ((Array.isArray(left) || typeof left === 'string') && prop === 'length') left = left.length;
        else if (left && typeof left === 'object' && Object.hasOwn(left, prop)) left = left[prop];
        else throw new Error(`Property "${prop}" does not exist.`);
        continue;
      }
      if (eat('[')) {
        const key = parseExpr();
        expect(']');
        if (Array.isArray(left) || typeof left === 'string') {
          if (!Number.isInteger(key) || key < 0 || key >= left.length) throw new Error('Index out of bounds.');
          left = left[key];
        } else if (left && typeof left === 'object' && Object.hasOwn(left, String(key))) {
          left = left[String(key)];
        } else {
          throw new Error('Cannot index this value.');
        }
        continue;
      }
      const op = peek().type;
      const p = PRECEDENCE[op];
      if (p === undefined || p < minPrec) break;
      take();
      if (op === '&&') {
        const right = parseExpr(p + 1);
        left = left && right;
      } else if (op === '||') {
        const right = parseExpr(p + 1);
        left = left || right;
      } else {
        const right = parseExpr(p + 1);
        switch (op) {
          case '+': left = left + right; break;
          case '-': left = left - right; break;
          case '*': left = left * right; break;
          case '/': if (right === 0) throw new Error('Cannot divide by zero.'); left = left / right; break;
          case '%': if (right === 0) throw new Error('Cannot divide by zero.'); left = left % right; break;
          case '==': left = left === right; break;
          case '!=': left = left !== right; break;
          case '>': left = left > right; break;
          case '<': left = left < right; break;
          case '>=': left = left >= right; break;
          case '<=': left = left <= right; break;
        }
      }
    }
    return left;
  }

  const value = parseExpr();
  expect('eof');
  return value;
}

export function interpolateSpark(value, state, locals = {}, functions = {}) {
  if (typeof value !== 'string') return String(value ?? '');
  return value.replace(/\{([^{}]+)\}/g, (_, body) => String(evalSparkExpr(body, state, locals, functions) ?? ''));
}
