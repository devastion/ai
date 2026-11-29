import type { Diagnostic, ParseResult } from '../diagnostic.ts';

const LINE = /^(?<file>.+?):(?<row>\d+):(?<col>\d+): (?<severity>error|warning): (?<message>.*)$/u;

function toDiagnostic(
  groups: Readonly<Record<string, string | undefined>>,
  checker: string,
): Diagnostic {
  const { file = '', row = '0', col = '0', severity, message = '' } = groups;
  return {
    checker,
    file,
    line: Number(row),
    col: Number(col),
    severity: severity === 'warning' ? 'warning' : 'error',
    code: '',
    message,
  };
}

/** GNU-style `file:line:col: severity: message`. There is no rule code. */
export function parseGnu(output: string, checker: string): ParseResult {
  const result: Diagnostic[] = [];
  for (const line of output.split(/\r?\n/u)) {
    const groups = LINE.exec(line)?.groups;
    if (groups !== undefined) {
      result.push(toDiagnostic(groups, checker));
    }
  }
  return result;
}
