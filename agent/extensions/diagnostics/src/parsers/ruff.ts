// Shape checked against ruff 0.17.4 (`ruff check --output-format json`, 2026-05).
import type { Diagnostic, ParseResult } from '../diagnostic.ts';
import { int, isRecord, parseJson, str } from './json.ts';

/** Every ruff finding counts as an error. */
export function parseRuff(output: string, checker: string): ParseResult {
  const data = parseJson(output);
  if (!Array.isArray(data)) {
    return undefined;
  }
  const result: Diagnostic[] = [];
  for (const item of data as unknown[]) {
    if (!isRecord(item)) {
      return undefined;
    }
    const location = isRecord(item['location']) ? item['location'] : {};
    result.push({
      checker,
      file: str(item['filename']),
      line: int(location['row'], 1),
      col: int(location['column'], 1),
      severity: 'error',
      code: str(item['code']),
      message: str(item['message']),
    });
  }
  return result;
}
