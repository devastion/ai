// Shape per ESLint's JSON formatter (v8/v9). Not checked against an installed binary: eslint is not
// installed in this environment, so this parser is verified against the documented format only.
import type { Diagnostic, ParseResult } from '../diagnostic.ts';
import { int, isRecord, parseJson, str } from './json.ts';

const ESLINT_ERROR_SEVERITY = 2;

function toDiagnostic(
  entry: Readonly<Record<string, unknown>>,
  message: Readonly<Record<string, unknown>>,
  checker: string,
): Diagnostic {
  return {
    checker,
    file: str(entry['filePath']),
    line: int(message['line'], 1),
    col: int(message['column'], 1),
    severity: message['severity'] === ESLINT_ERROR_SEVERITY ? 'error' : 'warning',
    code: str(message['ruleId']),
    message: str(message['message']),
  };
}

function fromEntry(entry: unknown, checker: string): Diagnostic[] | undefined {
  if (!isRecord(entry) || !Array.isArray(entry['messages'])) {
    return undefined;
  }
  const result: Diagnostic[] = [];
  for (const message of entry['messages'] as unknown[]) {
    if (isRecord(message)) {
      result.push(toDiagnostic(entry, message, checker));
    }
  }
  return result;
}

export function parseEslint(output: string, checker: string): ParseResult {
  const data = parseJson(output);
  if (!Array.isArray(data)) {
    return undefined;
  }
  const result: Diagnostic[] = [];
  for (const entry of data as unknown[]) {
    const diagnostics = fromEntry(entry, checker);
    if (diagnostics === undefined) {
      return undefined;
    }
    result.push(...diagnostics);
  }
  return result;
}
