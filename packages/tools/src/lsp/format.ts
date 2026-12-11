import { relative } from 'node:path';
import { LANGUAGES } from '../config.ts';
import type { LspFailure, LspManager, Server } from './manager.ts';
import { uriToPath } from './manager.ts';
import type { DocumentSymbol, Location } from './protocol.ts';

const MS_PER_SECOND = 1000;

export const SYMBOL_KINDS = new Map<number, string>([
  [2, 'module'],
  [3, 'namespace'],
  [5, 'class'],
  [6, 'method'],
  [7, 'property'],
  [8, 'field'],
  [9, 'constructor'],
  [10, 'enum'],
  [11, 'interface'],
  [12, 'function'],
  [13, 'variable'],
  [14, 'constant'],
  [22, 'enum member'],
  [23, 'struct'],
  [24, 'event'],
  [26, 'type parameter'],
]);

export function symbolKind(kind: number): string {
  return SYMBOL_KINDS.get(kind) ?? 'symbol';
}

export function shortPath(cwd: string, file: string): string {
  const inside = relative(cwd, file);
  return inside === '' || inside.startsWith('..') ? file : inside;
}

export function formatFailure(cwd: string, failure: LspFailure): string {
  if (failure.kind === 'unsupported') {
    return `lsp: ${failure.message}`;
  }
  return [
    `lsp: ${failure.language ?? 'language'} server unavailable for ${shortPath(cwd, failure.file)}: ${failure.message}`,
    ...(failure.command === undefined ? [] : [`command: ${failure.command}`]),
    ...(failure.root === undefined ? [] : [`workspace: ${failure.root}`]),
    ...(failure.hint === undefined ? [] : [`hint: ${failure.hint}`]),
  ].join('\n');
}

export function formatLocations(
  cwd: string,
  locations: ReadonlyArray<Location>,
  empty: string,
): string {
  if (locations.length === 0) {
    return empty;
  }
  return locations
    .map(
      (location) =>
        `${shortPath(cwd, uriToPath(location.uri))}:${location.range.start.line + 1}:${location.range.start.character + 1}`,
    )
    .join('\n');
}

function symbolLine(symbol: DocumentSymbol, depth: number): string {
  const detail = symbol.detail === '' ? '' : ` — ${symbol.detail}`;
  return `${'  '.repeat(depth)}${symbolKind(symbol.kind)} ${symbol.name}${detail} @ ${symbol.range.start.line + 1}-${symbol.range.end.line + 1}`;
}

function symbolLines(
  symbols: ReadonlyArray<DocumentSymbol>,
  depth: number,
): Array<string> {
  return symbols.flatMap((symbol) => [
    symbolLine(symbol, depth),
    ...symbolLines(symbol.children, depth + 1),
  ]);
}

export function formatSymbols(
  file: string,
  symbols: ReadonlyArray<DocumentSymbol>,
): string {
  if (symbols.length === 0) {
    return `${file}: no symbols`;
  }
  return [
    `${file}: ${symbols.length} top-level symbol(s)`,
    ...symbolLines(symbols, 1),
  ].join('\n');
}

export interface SymbolQuery {
  query: string;
  kinds: ReadonlySet<string>;
  exact: boolean;
  topLevelOnly: boolean;
  maxResults: number;
}

export interface SymbolMatch {
  symbol: DocumentSymbol;
  depth: number;
}

export function findSymbols(
  symbols: ReadonlyArray<DocumentSymbol>,
  query: SymbolQuery,
): Array<SymbolMatch> {
  const wanted = query.query.trim().toLowerCase();
  const matches: Array<SymbolMatch> = [];
  const hit = (symbol: DocumentSymbol): boolean => {
    if (query.kinds.size > 0 && !query.kinds.has(symbolKind(symbol.kind))) {
      return false;
    }
    const values = [symbol.name, symbol.detail].map((value) =>
      value.trim().toLowerCase(),
    );
    return values.some((value) =>
      query.exact ? value === wanted : value.includes(wanted),
    );
  };
  const visit = (
    entries: ReadonlyArray<DocumentSymbol>,
    depth: number,
  ): void => {
    for (const symbol of entries) {
      if (matches.length >= query.maxResults) {
        return;
      }
      if (hit(symbol)) {
        matches.push({ symbol, depth });
      }
      if (!query.topLevelOnly) {
        visit(symbol.children, depth + 1);
      }
    }
  };
  if (wanted !== '') {
    visit(symbols, 1);
  }
  return matches;
}

export function formatMatches(
  file: string,
  query: string,
  matches: ReadonlyArray<SymbolMatch>,
): string {
  if (matches.length === 0) {
    return `${file}: no symbols matching "${query}"`;
  }
  return [
    `${file}: ${matches.length} symbol(s) matching "${query}"`,
    ...matches.map(({ symbol, depth }) => symbolLine(symbol, depth)),
  ].join('\n');
}

function command(server: {
  command: string;
  args: ReadonlyArray<string>;
}): string {
  return [server.command, ...server.args].join(' ');
}

function runningLine(server: Server): string {
  const idle = Math.round((Date.now() - server.lastUsed) / MS_PER_SECOND);
  return `${server.language}: running (${server.spec.backend}; ${server.client.openCount()} open, ${server.active} active, idle ${idle}s) — ${command(server.spec)} [workspace ${server.root}]`;
}

function failedLine(failure: LspFailure): string {
  const workspace =
    failure.root === undefined ? '' : ` [workspace ${failure.root}]`;
  return `${failure.language ?? 'unknown'}: failed — ${failure.message}${workspace}`;
}

export function formatStatus(manager: LspManager): string {
  const cwd = manager.cwd();
  const servers = [...manager.servers()].sort((a, b) =>
    `${a.language}${a.root}`.localeCompare(`${b.language}${b.root}`),
  );
  const failures = [...manager.failures()].sort((a, b) =>
    `${a.language ?? ''}${a.root ?? ''}`.localeCompare(
      `${b.language ?? ''}${b.root ?? ''}`,
    ),
  );
  const seen = new Set([
    ...servers.map((server) => server.language),
    ...failures.flatMap((failure) =>
      failure.language === undefined ? [] : [failure.language],
    ),
  ]);
  const idle = LANGUAGES.filter((language) => !seen.has(language)).map(
    (language) => {
      const spec = manager.resolveServer(language, cwd);
      return `${language}: not started (${spec.backend}) — ${command(spec)}`;
    },
  );
  return [
    ...servers.map(runningLine),
    ...failures.map(failedLine),
    ...idle,
  ].join('\n');
}
