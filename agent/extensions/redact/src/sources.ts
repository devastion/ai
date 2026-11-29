import { join } from 'node:path';

import type { Secret } from './redact.ts';

export type SourceDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** File names in `dir`, or an empty list when it cannot be read. */
  readonly listDir: (dir: string) => readonly string[];
  /** Size in bytes of a regular file (symlinks followed), or `undefined` for anything else. */
  readonly fileSize: (path: string) => number | undefined;
  /** File text, or `undefined` when it cannot be read. */
  readonly readFile: (path: string) => string | undefined;
};

export type SourceOptions = {
  readonly cwd: string;
  readonly envNames: readonly string[];
  readonly minValueLength: number;
  readonly scanDotenv: boolean;
};

export type SourceCounts = { readonly env: number; readonly dotenv: number };

export const DEFAULT_ENV_NAMES: readonly string[] = [
  'TOKEN',
  'SECRET',
  'KEY',
  'PASSWORD',
  'PASSWD',
  'PASS',
  'CREDENTIAL',
  'AUTH',
  'PRIVATE',
];

/** Larger `.env` files are skipped: they are not config. */
export const MAX_DOTENV_BYTES = 1_000_000;

const DOTENV_SKIP = ['.example', '.sample', '.template'];
const LINE = /^\s*(?:export\s+)?(?<name>[A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(?<raw>.*)$/u;
const QUOTES = new Set(['"', "'"]);

function isDotenvName(name: string): boolean {
  if (name !== '.env' && !name.startsWith('.env.')) {
    return false;
  }
  return !DOTENV_SKIP.some((suffix) => name.endsWith(suffix));
}

function unquote(raw: string): string {
  const value = raw.trim();
  const first = value.at(0);
  if (first !== undefined && QUOTES.has(first)) {
    const end = value.indexOf(first, 1);
    return end === -1 ? value.slice(1) : value.slice(1, end);
  }
  const comment = value.search(/\s#/u);
  return (comment === -1 ? value : value.slice(0, comment)).trim();
}

/** Joins the lines after `start` up to the one holding the closing quote; undefined if none. */
function continuation(lines: readonly string[], start: number, quote: string): number | undefined {
  const end = lines.findIndex((line, index) => index > start && line.includes(quote));
  return end === -1 ? undefined : end;
}

type Parsed = {
  readonly entry: { name: string; value: string } | undefined;
  readonly next: number;
};

/** The line that closes a quoted value opened on line `i` and not closed there. */
function closingLine(lines: readonly string[], i: number, raw: string): number | undefined {
  const quote = raw.at(0);
  if (quote === undefined || !QUOTES.has(quote) || raw.slice(1).includes(quote)) {
    return undefined;
  }
  return continuation(lines, i, quote);
}

/** Parses the entry that starts at line `i`. A quoted value may continue on the next lines. */
function parseEntry(lines: readonly string[], i: number): Parsed {
  const line = lines[i] ?? '';
  const groups = line.trimStart().startsWith('#') ? undefined : LINE.exec(line)?.groups;
  const name = groups?.['name'];
  const raw = groups?.['raw']?.trimStart();
  if (name === undefined || raw === undefined) {
    return { entry: undefined, next: i + 1 };
  }
  const unterminated = closingLine(lines, i, raw);
  if (unterminated === undefined) {
    return { entry: { name, value: unquote(raw) }, next: i + 1 };
  }
  const joined = [raw, ...lines.slice(i + 1, unterminated + 1)].join('\n');
  return { entry: { name, value: unquote(joined) }, next: unterminated + 1 };
}

/** Parses `KEY=value` lines. A quoted value may span lines. Other lines are ignored. */
export function parseDotenv(text: string): Array<{ name: string; value: string }> {
  const entries: Array<{ name: string; value: string }> = [];
  const lines = text.split(/\r?\n/u);
  let i = 0;
  while (i < lines.length) {
    const { entry, next } = parseEntry(lines, i);
    if (entry !== undefined) {
      entries.push(entry);
    }
    i = next;
  }
  return entries;
}

function collectDotenv(deps: SourceDeps, options: SourceOptions): Secret[] {
  const secrets: Secret[] = [];
  for (const file of deps.listDir(options.cwd).filter((name) => isDotenvName(name))) {
    const path = join(options.cwd, file);
    const size = deps.fileSize(path);
    const text = size !== undefined && size <= MAX_DOTENV_BYTES ? deps.readFile(path) : undefined;
    for (const { name, value } of parseDotenv(text ?? '')) {
      if (value.length >= options.minValueLength) {
        secrets.push({ value, kind: `dotenv:${name}` });
      }
    }
  }
  return secrets;
}

/**
 * Collects secret values from the environment and `.env` files in `cwd` (redact spec §3). The
 * values are returned to the caller only; they must never be shown or stored.
 */
export function collectSecrets(deps: SourceDeps, options: SourceOptions): Secret[] {
  const secrets: Secret[] = [];
  const names = options.envNames.map((name) => name.toUpperCase());
  for (const [name, value] of Object.entries(deps.env)) {
    const upper = name.toUpperCase();
    if (
      value !== undefined &&
      value.length >= options.minValueLength &&
      names.some((part) => upper.includes(part))
    ) {
      secrets.push({ value, kind: `env:${name}` });
    }
  }
  if (options.scanDotenv) {
    secrets.push(...collectDotenv(deps, options));
  }
  return secrets;
}

export function countSources(secrets: readonly Secret[]): SourceCounts {
  const env = secrets.filter((secret) => secret.kind.startsWith('env:')).length;
  return { env, dotenv: secrets.length - env };
}
