// Spark Core v0.3.0 — public API (zero external dependencies).
export const SPARK_VERSION = '0.3.6-alpha.1';
export { SparkDiagnosticError, createDiagnostic } from './diagnostics.js';
export { lexSpark, isSparkSource, THEME_PRESETS, RESERVED_KEYWORDS } from './lexer.js';
export { SPARK_AST_VERSION } from './ast.js';
export { parseSpark } from './parser.js';
export { analyzeSpark, assertValidSpark } from './analyzer.js';
export { SPARK_BUILTINS, evalSparkExpr, interpolateSpark, runPureFunction } from './stdlib.js';
export { safeSparkFetch } from './network.js';
export { compileAstToForge, compileSpark, compileSparkToForge, formatSpark } from './compiler.js';
export { SparkRuntime } from './runtime.js';
export { getCompletionMetadata } from './lsp.js';
