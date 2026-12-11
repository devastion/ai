import type { CheckerName } from '../config.ts';

export type CheckName = CheckerName | `lsp:${string}`;

export interface Diagnostic {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  rule: string;
  message: string;
  checker: CheckName;
  alsoFrom?: ReadonlyArray<CheckName>;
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

export function parseShellcheck(output: string): Array<Diagnostic> {
  const root = parse(output);
  return list(isObject(root) ? root.comments : undefined)
    .filter((c) => c.level === 'error' || c.level === 'warning')
    .map((c) => ({
      file: str(c.file),
      line: num(c.line, 1),
      column: num(c.column, 1),
      severity: severity(c.level),
      rule: `SC${num(c.code)}`,
      message: str(c.message),
      checker: 'shellcheck' as const,
    }));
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
  shellcheck: parseShellcheck,
};
