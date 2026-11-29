// Format checked against TypeScript 7.0.2 (`tsc --noEmit --pretty false`, 2026-05).
import type { Diagnostic, ParseResult } from '../diagnostic.ts';

const LINE =
  /^(?<file>.+)\((?<row>\d+),(?<col>\d+)\): (?<severity>error|warning) (?<code>TS\d+): (?<message>.*)$/u;

function toDiagnostic(
  groups: Readonly<Record<string, string | undefined>>,
  checker: string,
): Diagnostic {
  const { file = '', row = '0', col = '0', severity, code = '', message = '' } = groups;
  return {
    checker,
    file,
    line: Number(row),
    col: Number(col),
    severity: severity === 'warning' ? 'warning' : 'error',
    code,
    message,
  };
}

/** Continuation lines are indented and belong to the previous diagnostic's message. */
export function parseTsc(output: string, checker: string): ParseResult {
  const result: Diagnostic[] = [];
  for (const line of output.split(/\r?\n/u)) {
    const groups = LINE.exec(line)?.groups;
    if (groups !== undefined) {
      result.push(toDiagnostic(groups, checker));
    } else if (/^\s+\S/u.test(line)) {
      const last = result.pop();
      if (last !== undefined) {
        result.push({ ...last, message: `${last.message}\n${line.trim()}` });
      }
    }
  }
  return result;
}
