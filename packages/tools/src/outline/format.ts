// The outline text for the model: counts first, then the symbols (file) or one line per file (directory), bounded.
import { relative } from 'node:path';
import { countSymbols } from './parse.ts';
import type { FileOutline, OutlineSymbol } from './parse.ts';

const MAX_EXPORTS_SHOWN = 8;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function shown(cwd: string, file: string): string {
  return relative(cwd, file) || file;
}

function symbolLine(symbol: OutlineSymbol, depth: number): string {
  const range =
    symbol.start === symbol.end
      ? `L${symbol.start}`
      : `L${symbol.start}-${symbol.end}`;
  const exported = symbol.exported && depth === 0 ? 'export ' : '';
  return `${'  '.repeat(depth)}${range} ${exported}${symbol.kind} ${symbol.name}`;
}

function flatten(
  symbols: ReadonlyArray<OutlineSymbol>,
  depth = 0,
): Array<string> {
  return symbols.flatMap((symbol) => [
    symbolLine(symbol, depth),
    ...flatten(symbol.children ?? [], depth + 1),
  ]);
}

export function formatFile(
  cwd: string,
  outline: FileOutline,
  maxItems: number,
): string {
  const total = countSymbols(outline.symbols);
  const exportedCount = outline.symbols.filter((s) => s.exported).length;
  const lines = [
    `outline: ${shown(cwd, outline.file)}: ${plural(total, 'symbol')} (${exportedCount} exported)`,
  ];
  if (outline.error !== undefined) {
    lines.push(`could not be parsed: ${outline.error}`);
  }
  const all = flatten(outline.symbols);
  lines.push(...all.slice(0, maxItems));
  if (all.length > maxItems) {
    lines.push(
      `[truncated: showing ${maxItems} of ${all.length} symbols; outline a single file or a subdirectory for the rest]`,
    );
  }
  return lines.join('\n');
}

export function formatDirectory(
  cwd: string,
  directory: string,
  outlines: ReadonlyArray<FileOutline>,
  notes: ReadonlyArray<string>,
  maxItems: number,
): string {
  const symbols = outlines.reduce(
    (sum, outline) => sum + countSymbols(outline.symbols),
    0,
  );
  const lines = [
    `outline: ${relative(cwd, directory) || '.'}/: ${plural(outlines.length, 'file')}, ${plural(symbols, 'symbol')}`,
  ];
  for (const outline of outlines.slice(0, maxItems)) {
    const names = outline.symbols.filter((s) => s.exported).map((s) => s.name);
    const exports =
      names.length === 0
        ? ''
        : `; exports: ${names.slice(0, MAX_EXPORTS_SHOWN).join(', ')}${names.length > MAX_EXPORTS_SHOWN ? `, +${names.length - MAX_EXPORTS_SHOWN} more` : ''}`;
    const error =
      outline.error === undefined
        ? ''
        : ` (could not be parsed: ${outline.error})`;
    lines.push(
      `${shown(cwd, outline.file)}: ${plural(countSymbols(outline.symbols), 'symbol')}${exports}${error}`,
    );
  }
  if (outlines.length > maxItems) {
    lines.push(
      `[truncated: showing ${maxItems} of ${outlines.length} files; outline a subdirectory for the rest]`,
    );
  }
  lines.push(...notes);
  return lines.join('\n');
}
