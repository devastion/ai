import { symbolKind } from '../lsp/format.ts';
import type { DocumentSymbol, Position } from '../lsp/protocol.ts';

const MAX_LISTED_LINES = 10;

export type Located = { position: Position } | { error: string };

function escaped(name: string): string {
  return name.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

function identifier(name: string): RegExp {
  return new RegExp(`(?<![\\w$])${escaped(name)}(?![\\w$])`, 'u');
}

function occurrenceIn(
  lines: ReadonlyArray<string>,
  name: string,
  fromLine: number,
  toLine: number,
): Position | undefined {
  const pattern = identifier(name);
  for (let line = fromLine; line <= toLine && line < lines.length; line += 1) {
    const found = pattern.exec(lines[line] ?? '');
    if (found !== null) {
      return { line, character: found.index };
    }
  }
  return undefined;
}

function linesWith(lines: ReadonlyArray<string>, name: string): Array<number> {
  const pattern = identifier(name);
  return lines.flatMap((text, index) =>
    pattern.test(text) ? [index + 1] : [],
  );
}

function descend(
  symbols: ReadonlyArray<DocumentSymbol>,
  path: ReadonlyArray<string>,
): DocumentSymbol | undefined {
  const [head, ...rest] = path;
  for (const symbol of symbols) {
    if (symbol.name !== head) {
      continue;
    }
    if (rest.length === 0) {
      return symbol;
    }
    const inner = descend(symbol.children, rest);
    if (inner !== undefined) {
      return inner;
    }
  }
  return undefined;
}

function declaration(
  symbols: ReadonlyArray<DocumentSymbol>,
  name: string,
): DocumentSymbol | undefined {
  for (const symbol of symbols) {
    if (symbol.name === name) {
      return symbol;
    }
    const inner = declaration(symbol.children, name);
    if (inner !== undefined) {
      return inner;
    }
  }
  return undefined;
}

function notFound(
  lines: ReadonlyArray<string>,
  name: string,
  symbol: string,
  line: number | undefined,
): string {
  const where = linesWith(lines, name);
  if (where.length === 0) {
    return `${symbol} does not appear in the file as an identifier`;
  }
  const listed = where.slice(0, MAX_LISTED_LINES).join(', ');
  const more = where.length > MAX_LISTED_LINES ? ', …' : '';
  const scope = line === undefined ? '' : ` on line ${line}`;
  return `${name} does not appear${scope}; it appears on ${where.length === 1 ? 'line' : 'lines'} ${listed}${more}`;
}

export function locateSymbol(
  text: string,
  symbol: string,
  line: number | undefined,
  symbols: ReadonlyArray<DocumentSymbol>,
): Located {
  const lines = text.split('\n');
  const path = symbol.split('.').filter(Boolean);
  const name = path.at(-1) ?? symbol;
  if (line !== undefined) {
    const found = occurrenceIn(lines, name, line - 1, line - 1);
    return found === undefined
      ? { error: notFound(lines, name, symbol, line) }
      : { position: found };
  }
  const declared =
    path.length > 1 ? descend(symbols, path) : declaration(symbols, name);
  if (path.length > 1 && declared === undefined) {
    return { error: `${symbol} is not a symbol of the file` };
  }
  const start = declared?.range.start.line ?? 0;
  const end = declared?.range.end.line ?? lines.length - 1;
  const found =
    occurrenceIn(lines, name, start, end) ??
    occurrenceIn(lines, name, 0, lines.length - 1);
  return found === undefined
    ? { error: notFound(lines, name, symbol, undefined) }
    : { position: found };
}

export function kindAt(
  symbols: ReadonlyArray<DocumentSymbol>,
  name: string,
  at: Position,
): string {
  for (const symbol of symbols) {
    const { start, end } = symbol.range;
    if (at.line < start.line || at.line > end.line) {
      continue;
    }
    const inner = kindAt(symbol.children, name, at);
    if (inner !== 'symbol') {
      return inner;
    }
    if (symbol.name === name) {
      return symbolKind(symbol.kind);
    }
  }
  return 'symbol';
}

export function isImportLine(text: string): boolean {
  return /^(?:import\b|from\s+\S+\s+import\b|(?:const|let|var)\s.*\brequire\()/u.test(
    text,
  );
}
