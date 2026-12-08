// Beginner-friendly compiler diagnostics for Spark.
export class SparkDiagnosticError extends Error {
  constructor({
    message,
    line = 1,
    column = 1,
    filename = '<source>',
    source = '',
    suggestion = '',
    code = 'SPARK_ERROR'
  }) {
    super(message);
    this.name = 'SparkDiagnosticError';
    this.line = line;
    this.column = column;
    this.filename = filename;
    this.source = source;
    this.suggestion = suggestion;
    this.code = code;
  }

  format() {
    const lines = String(this.source || '').replace(/\r\n?/g, '\n').split('\n');
    const srcLine = lines[this.line - 1] ?? '';
    const lineNumStr = String(this.line);
    const gutter = ' '.repeat(lineNumStr.length);
    const caretOffset = Math.max(0, Math.min(srcLine.length, (this.column || 1) - 1));
    const parts = [
      `Error [${this.code}] in ${this.filename} (line ${this.line}, column ${this.column}):`,
      `  ${this.message}`
    ];
    if (srcLine.length > 0) {
      parts.push(
        `  ${gutter} |`,
        `  ${lineNumStr} | ${srcLine}`,
        `  ${gutter} | ${' '.repeat(caretOffset)}^`
      );
    }
    if (this.suggestion) {
      parts.push(`  Tip: ${this.suggestion}`);
    }
    return parts.join('\n');
  }
}

export function createDiagnostic(severity, { message, line = 1, column = 1, filename = '<source>', suggestion = '', code = 'SPARK_DIAG' }) {
  return { severity, code, message, line, column, filename, suggestion };
}
