// Parsers for each checker's machine-readable output. Each returns diagnostics with file paths as the checker wrote
// them (relative to the working directory, or absolute); unparseable input yields no diagnostics, never an exception.
import type { CheckerName } from '../config.ts';

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  rule: string;
  message: string;
  checker: CheckerName;
}

type Json = string | number | boolean | null | Array<Json> | JsonObject;
interface JsonObject {
  [key: string]: Json;
}

function isJson(value: unknown): value is Json {
  if (
    value === null ||
    ['string', 'number', 'boolean'].includes(typeof value)
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item: unknown) => isJson(item));
  }
  return (
    typeof value === 'object' &&
    Object.values(value).every((item: unknown) => isJson(item))
  );
}

function parse(text: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isJson(value) ? value : undefined;
  } catch {
    // A checker that crashed prints text, not JSON: the caller reports its raw output.
    return undefined;
  }
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: Json | undefined): Array<JsonObject> {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

function str(value: Json | undefined, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: Json | undefined, fallback = 0): number {
  return typeof value === 'number' ? value : fallback;
}

function severity(value: Json | undefined): 'error' | 'warning' {
  return value === 'error' ||
    value === 2 ||
    value === 'major' ||
    value === 'critical' ||
    value === 'blocker'
    ? 'error'
    : 'warning';
}

/** `file(line,col): error TS1234: message`, one per line (`tsc --pretty false`). */
export function parseTsc(output: string): Array<Diagnostic> {
  const out: Array<Diagnostic> = [];
  for (const line of output.split('\n')) {
    const m = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(
      line.trim(),
    );
    if (m) {
      out.push({
        file: m[1] ?? '',
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4] === 'error' ? 'error' : 'warning',
        rule: m[5] ?? '',
        message: m[6] ?? '',
        checker: 'tsc',
      });
    }
  }
  return out;
}

/** `oxlint --format json`: `{ diagnostics: [{ message, code, severity, filename, labels: [{ span: { line, column } }] }] }`. */
export function parseOxlint(output: string): Array<Diagnostic> {
  const root = parse(output);
  return list(isObject(root) ? root.diagnostics : undefined).map((d) => {
    const span = list(d.labels)[0]?.span;
    return {
      file: str(d.filename),
      line: num(isObject(span) ? span.line : undefined, 1),
      column: num(isObject(span) ? span.column : undefined, 1),
      severity: severity(d.severity),
      rule: str(d.code),
      message: str(d.message),
      checker: 'oxlint',
    };
  });
}

/** `eslint --format json`: `[{ filePath, messages: [{ ruleId, severity, message, line, column }] }]`. */
export function parseEslint(output: string): Array<Diagnostic> {
  return list(parse(output)).flatMap((file) =>
    list(file.messages).map((m) => ({
      file: str(file.filePath),
      line: num(m.line, 1),
      column: num(m.column, 1),
      severity: severity(m.severity),
      rule: str(m.ruleId, 'eslint'),
      message: str(m.message),
      checker: 'eslint' as const,
    })),
  );
}

/** `ruff check --output-format json`: `[{ code, message, filename, location: { row, column } }]`. */
export function parseRuff(output: string): Array<Diagnostic> {
  return list(parse(output)).map((d) => ({
    file: str(d.filename),
    line: num(isObject(d.location) ? d.location.row : undefined, 1),
    column: num(isObject(d.location) ? d.location.column : undefined, 1),
    severity: 'error' as const,
    rule: str(d.code, 'syntax'),
    message: str(d.message),
    checker: 'ruff' as const,
  }));
}

/** `pyright --outputjson`: `{ generalDiagnostics: [{ file, severity, message, rule, range: { start: { line, character } } }] }` (0-based). */
export function parsePyright(output: string): Array<Diagnostic> {
  const root = parse(output);
  return list(isObject(root) ? root.generalDiagnostics : undefined)
    .filter((d) => d.severity === 'error' || d.severity === 'warning')
    .map((d) => {
      const start =
        isObject(d.range) && isObject(d.range.start)
          ? d.range.start
          : undefined;
      return {
        file: str(d.file),
        line: num(start?.line) + 1,
        column: num(start?.character) + 1,
        severity: severity(d.severity),
        rule: str(d.rule, 'pyright'),
        message: str(d.message),
        checker: 'pyright' as const,
      };
    });
}

/** `ty check --output-format concise`: `file:line:col: error[rule] message`. */
export function parseTy(output: string): Array<Diagnostic> {
  const out: Array<Diagnostic> = [];
  for (const line of output.split('\n')) {
    const m = /^(.+?):(\d+):(\d+): (error|warning)\[([^\]]+)\] (.*)$/.exec(
      line.trim(),
    );
    if (m) {
      out.push({
        file: m[1] ?? '',
        line: Number(m[2]),
        column: Number(m[3]),
        severity: m[4] === 'error' ? 'error' : 'warning',
        rule: m[5] ?? '',
        message: m[6] ?? '',
        checker: 'ty',
      });
    }
  }
  return out;
}

export const PARSERS: Readonly<
  Record<CheckerName, (output: string) => Array<Diagnostic>>
> = {
  tsc: parseTsc,
  oxlint: parseOxlint,
  eslint: parseEslint,
  ruff: parseRuff,
  pyright: parsePyright,
  ty: parseTy,
};
