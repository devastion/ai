// Shape checked against pyright 1.1.414 (`pyright --outputjson`, 2026-05). Positions are 0-based.
import type { Diagnostic, ParseResult, Severity } from '../diagnostic.ts';
import { int, isRecord, parseJson, str } from './json.ts';

function severityOf(value: unknown): Severity {
  if (value === 'warning') {
    return 'warning';
  }
  return value === 'information' ? 'info' : 'error';
}

function toDiagnostic(item: Readonly<Record<string, unknown>>, checker: string): Diagnostic {
  const range = isRecord(item['range']) ? item['range'] : {};
  const start = isRecord(range['start']) ? range['start'] : {};
  return {
    checker,
    file: str(item['file']),
    line: int(start['line'], 0) + 1,
    col: int(start['character'], 0) + 1,
    severity: severityOf(item['severity']),
    code: str(item['rule']),
    message: str(item['message']),
  };
}

export function parsePyright(output: string, checker: string): ParseResult {
  const data = parseJson(output);
  if (!isRecord(data) || !Array.isArray(data['generalDiagnostics'])) {
    return undefined;
  }
  const result: Diagnostic[] = [];
  for (const item of data['generalDiagnostics'] as unknown[]) {
    if (!isRecord(item)) {
      return undefined;
    }
    result.push(toDiagnostic(item, checker));
  }
  return result;
}
