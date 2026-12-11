import { isObject, list, num, parseJson, str } from '../json.ts';
import type { Json } from '../json.ts';

export interface Location {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface Definition extends Location {
  kind: string;
  name: string;
}

export interface Reference extends Location {
  write: boolean;
  definition: boolean;
  import: boolean;
}

export interface ReferencesResult {
  symbol: string;
  line: number;
  config: string | undefined;
  searched: number;
  definitions: Array<Definition>;
  references: Array<Reference>;
}

function locationOf(value: Json): Location {
  const item = isObject(value) ? value : {};
  return {
    file: str(item.file),
    line: num(item.line),
    column: num(item.column),
    text: str(item.text),
  };
}

export function parseReferences(
  stdout: string,
): ReferencesResult | { error: string } {
  const root = parseJson(stdout.trim().split('\n').at(-1) ?? '');
  if (!isObject(root)) {
    return { error: 'the references script printed no JSON' };
  }
  if (typeof root.error === 'string') {
    return { error: root.error };
  }
  return {
    symbol: str(root.symbol),
    line: num(root.line),
    config: typeof root.config === 'string' ? root.config : undefined,
    searched: num(root.searched),
    definitions: list(root.definitions).map((value) => ({
      ...locationOf(value),
      kind: isObject(value) ? str(value.kind) : '',
      name: isObject(value) ? str(value.name) : '',
    })),
    references: list(root.references).map((value) => ({
      ...locationOf(value),
      write: isObject(value) && value.write === true,
      definition: isObject(value) && value.definition === true,
      import: isObject(value) && value.import === true,
    })),
  };
}
