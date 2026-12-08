// Multi-file .spark module resolver with circular dependency detection,
// duplicate import deduplication, and strict project-root security boundaries.
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { SparkDiagnosticError } from './diagnostics.js';
import { parseSpark } from './parser.js';

export async function resolveSparkModules(entrySource, { entryPath, rootDir, readFileFn = null }) {
  const absRoot = path.resolve(rootDir || path.dirname(entryPath));
  const realRoot = readFileFn ? absRoot : await realpath(absRoot).catch(() => absRoot);
  const absEntry = path.resolve(entryPath);
  const loader = readFileFn || (p => readFile(p, 'utf8'));

  const cache = new Map();
  const sourceMap = new Map([[absEntry, entrySource]]);

  async function loadModule(filePath, stack, fromImp = null, fromSource = '') {
    const absPath = path.resolve(filePath);
    if (absPath !== absRoot && !absPath.startsWith(absRoot + path.sep)) {
      throw new SparkDiagnosticError({
        message: `Import "${fromImp?.path || filePath}" escapes the project root directory.`,
        line: fromImp?.line || 1,
        column: fromImp?.column || 1,
        filename: stack.at(-1) || absEntry,
        source: fromSource,
        suggestion: 'Keep all imported .spark files inside your project folder using relative paths like "./components/Card.spark".',
        code: 'SPARK_MOD_BOUNDARY'
      });
    }
    // Check resolved symlink target against real project root (prevents symlink escape attacks)
    if (!readFileFn) {
      let realTarget;
      try { realTarget = await realpath(absPath); } catch { realTarget = null; }
      if (realTarget && realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
        throw new SparkDiagnosticError({
          message: `Import "${fromImp?.path || filePath}" is a symbolic link pointing outside the project root.`,
          line: fromImp?.line || 1,
          column: fromImp?.column || 1,
          filename: stack.at(-1) || absEntry,
          source: fromSource,
          suggestion: 'Replace the symlink with a file inside your project directory.',
          code: 'SPARK_MOD_SYMLINK_ESCAPE'
        });
      }
    }
    if (stack.includes(absPath)) {
      const cycle = [...stack.slice(stack.indexOf(absPath)), absPath].map(p => path.relative(absRoot, p) || path.basename(p)).join(' -> ');
      throw new SparkDiagnosticError({
        message: `Circular import detected: ${cycle}`,
        line: fromImp?.line || 1,
        column: fromImp?.column || 1,
        filename: stack.at(-1) || absEntry,
        source: fromSource,
        suggestion: 'Break the cycle by moving shared functions or components into a third helper file.',
        code: 'SPARK_MOD_CIRCULAR'
      });
    }
    if (cache.has(absPath)) return cache.get(absPath);

    let src;
    if (sourceMap.has(absPath)) {
      src = sourceMap.get(absPath);
    } else {
      try {
        src = await loader(absPath);
        sourceMap.set(absPath, src);
      } catch {
        throw new SparkDiagnosticError({
          message: `Could not find imported file "${fromImp?.path || filePath}".`,
          line: fromImp?.line || 1,
          column: fromImp?.column || 1,
          filename: stack.at(-1) || absEntry,
          source: fromSource,
          suggestion: 'Check that the relative file path and .spark extension are spelled correctly.',
          code: 'SPARK_MOD_NOT_FOUND'
        });
      }
    }

    const isRoot = absPath === absEntry;
    const ast = parseSpark(src, absPath, { allowModule: !isRoot });
    const nextStack = [...stack, absPath];

    const mergedComponents = [];
    const mergedFunctions = [];
    const mergedActions = [];
    const seenKeys = new Set();

    const addDef = (list, def, qualifiedName) => {
      const key = `${def.kind}:${qualifiedName}`;
      if (seenKeys.has(key)) return; // deduplicate repeated diamond imports
      seenKeys.add(key);
      list.push(qualifiedName === def.name ? def : { ...def, name: qualifiedName });
    };

    for (const imp of ast.imports || []) {
      if (!imp.path.endsWith('.spark')) {
        throw new SparkDiagnosticError({
          message: `Import "${imp.path}" must point to a .spark file.`,
          line: imp.line, column: imp.column, filename: absPath, source: src,
          suggestion: 'Use a relative .spark path such as "./helpers.spark".',
          code: 'SPARK_MOD_EXT'
        });
      }
      if (path.isAbsolute(imp.path)) {
        throw new SparkDiagnosticError({
          message: `Absolute import paths are not allowed ("${imp.path}").`,
          line: imp.line, column: imp.column, filename: absPath, source: src,
          suggestion: 'Use a relative path starting with "./" or "../".',
          code: 'SPARK_MOD_ABS'
        });
      }
      const targetPath = path.resolve(path.dirname(absPath), imp.path);
      const child = await loadModule(targetPath, nextStack, imp, src);

      const exportable = (items) => {
        const explicit = items.filter(x => x.exported);
        return explicit.length ? explicit : items;
      };
      const childComps = exportable(child.components);
      const childFns = exportable(child.functions);
      const childActs = exportable(child.actions);

      if (imp.importKind === 'all') {
        for (const c of childComps) addDef(mergedComponents, c, c.name);
        for (const f of childFns) addDef(mergedFunctions, f, f.name);
        for (const a of childActs) addDef(mergedActions, a, a.name);
      } else if (imp.importKind === 'namespace') {
        for (const c of childComps) addDef(mergedComponents, c, `${imp.namespace}.${c.name}`);
        for (const f of childFns) addDef(mergedFunctions, f, `${imp.namespace}.${f.name}`);
        for (const a of childActs) addDef(mergedActions, a, `${imp.namespace}.${a.name}`);
      } else if (imp.importKind === 'named') {
        for (const spec of imp.specifiers) {
          const c = childComps.find(x => x.name === spec);
          const f = childFns.find(x => x.name === spec);
          const a = childActs.find(x => x.name === spec);
          if (!c && !f && !a) {
            throw new SparkDiagnosticError({
              message: `Module "${imp.path}" does not export "${spec}".`,
              line: imp.line, column: imp.column, filename: absPath, source: src,
              suggestion: `Available exports: ${[...childComps, ...childFns, ...childActs].map(x => x.name).join(', ') || 'none'}.`,
              code: 'SPARK_MOD_MISSING_EXPORT'
            });
          }
          if (c) addDef(mergedComponents, c, c.name);
          if (f) addDef(mergedFunctions, f, f.name);
          if (a) addDef(mergedActions, a, a.name);
        }
      }
    }

    for (const c of ast.components) addDef(mergedComponents, c, c.name);
    for (const f of ast.functions) addDef(mergedFunctions, f, f.name);
    for (const a of ast.actions) addDef(mergedActions, a, a.name);

    const resolvedAst = {
      ...ast,
      components: mergedComponents,
      functions: mergedFunctions,
      actions: mergedActions
    };
    cache.set(absPath, resolvedAst);
    return resolvedAst;
  }

  const ast = await loadModule(absEntry, []);
  return { ast, files: [...sourceMap.keys()], sourceMap };
}
