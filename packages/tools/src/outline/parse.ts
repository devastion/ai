import { isObject, list, parseJson } from '../json.ts';
import type { Json } from '../json.ts';

export interface OutlineSymbol {
  name: string;
  kind: string;
  exported: boolean;
  start: number;
  end: number;
  source?: string;
  children?: Array<OutlineSymbol>;
}

export interface FileOutline {
  file: string;
  symbols: Array<OutlineSymbol>;
  error?: string;
}

function symbolOf(value: Json | undefined): OutlineSymbol | undefined {
  if (
    !isObject(value) ||
    typeof value.name !== 'string' ||
    typeof value.kind !== 'string' ||
    typeof value.start !== 'number' ||
    typeof value.end !== 'number'
  ) {
    return undefined;
  }
  const children = Array.isArray(value.children)
    ? value.children.map(symbolOf).filter((s) => s !== undefined)
    : undefined;
  return {
    name: value.name,
    kind: value.kind,
    exported: value.exported === true,
    start: value.start,
    end: value.end,
    ...(typeof value.source === 'string' && { source: value.source }),
    ...(children && { children }),
  };
}

export function parseOutput(
  stdout: string,
): { files: Array<FileOutline> } | { error: string } {
  const root = parseJson(stdout);
  if (root === undefined) {
    return { error: 'the outline script printed no JSON' };
  }
  if (isObject(root) && typeof root.error === 'string') {
    return { error: root.error };
  }
  if (!isObject(root) || !Array.isArray(root.files)) {
    return { error: 'the outline script printed an unexpected result' };
  }
  const files: Array<FileOutline> = [];
  for (const item of root.files) {
    if (isObject(item) && typeof item.file === 'string') {
      files.push({
        file: item.file,
        symbols: list(item.symbols)
          .map(symbolOf)
          .filter((s) => s !== undefined),
        ...(typeof item.error === 'string' && { error: item.error }),
      });
    }
  }
  return { files };
}

export function countSymbols(symbols: ReadonlyArray<OutlineSymbol>): number {
  return symbols.reduce(
    (total, symbol) => total + 1 + countSymbols(symbol.children ?? []),
    0,
  );
}
