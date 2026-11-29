import { readFile } from 'node:fs/promises';

export type StatuslineConfig = {
  readonly hideStatuses: readonly string[];
  readonly pathMaxChars: number;
  readonly maxSkills: number;
  readonly gitRefreshMs: number;
  readonly stopwatchWarnSec: number;
};

export function defaultConfig(): StatuslineConfig {
  return {
    hideStatuses: ['subagents'],
    pathMaxChars: 40,
    maxSkills: 3,
    gitRefreshMs: 5000,
    stopwatchWarnSec: 300,
  };
}

export type ConfigResult = { readonly config: StatuslineConfig; readonly warnings: string[] };

const MIN_PATH_CHARS = 2;
const KNOWN_KEYS = Object.keys(defaultConfig());

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isCount(min: number): (value: unknown) => value is number {
  return (value): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min;
}

function isSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

type Field<T> = {
  readonly source: string;
  readonly raw: Readonly<Record<string, unknown>>;
  readonly warn: (message: string) => void;
  readonly key: string;
  readonly guard: (value: unknown) => value is T;
  readonly expects: string;
  readonly fallback: T;
};

function field<T>(f: Field<T>): T {
  const value = f.raw[f.key];
  if (value === undefined) {
    return f.fallback;
  }
  if (f.guard(value)) {
    return value;
  }
  f.warn(
    `statusline: ${f.source}: "${f.key}" must be ${f.expects}; using ${JSON.stringify(f.fallback)}`,
  );
  return f.fallback;
}

type Base = Pick<Field<unknown>, 'source' | 'raw' | 'warn'>;

function buildConfig(base: Base): StatuslineConfig {
  const defaults = defaultConfig();
  return {
    hideStatuses: field({
      ...base,
      key: 'hideStatuses',
      guard: isStrings,
      expects: 'an array of strings',
      fallback: defaults.hideStatuses,
    }),
    pathMaxChars: field({
      ...base,
      key: 'pathMaxChars',
      guard: isCount(MIN_PATH_CHARS),
      expects: `an integer >= ${String(MIN_PATH_CHARS)}`,
      fallback: defaults.pathMaxChars,
    }),
    maxSkills: field({
      ...base,
      key: 'maxSkills',
      guard: isCount(0),
      expects: 'an integer >= 0',
      fallback: defaults.maxSkills,
    }),
    gitRefreshMs: field({
      ...base,
      key: 'gitRefreshMs',
      guard: isCount(0),
      expects: 'an integer >= 0',
      fallback: defaults.gitRefreshMs,
    }),
    stopwatchWarnSec: field({
      ...base,
      key: 'stopwatchWarnSec',
      guard: isSeconds,
      expects: 'a number >= 0',
      fallback: defaults.stopwatchWarnSec,
    }),
  };
}

/** Merges `raw` over the defaults. A bad value or an unknown key falls back with one warning. */
export function validateConfig(raw: unknown, source: string): ConfigResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      config: defaultConfig(),
      warnings: [`statusline: ${source} must hold a JSON object; using defaults`],
    };
  }
  const warnings = Object.keys(raw)
    .filter((key) => !KNOWN_KEYS.includes(key))
    .map((key) => `statusline: ${source}: unknown key "${key}" ignored`);
  const base = {
    source,
    raw: Object.fromEntries(Object.entries(raw)),
    warn: (message: string) => warnings.push(message),
  };
  return { config: buildConfig(base), warnings };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Reads the global file. A missing file is normal; any other failure falls back with a warning. */
export async function loadConfig(path: string): Promise<ConfigResult> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    return {
      config: defaultConfig(),
      warnings: isMissing(error) ? [] : [`statusline: cannot read ${path}: ${String(error)}`],
    };
  }
  try {
    return validateConfig(JSON.parse(text), path);
  } catch (error) {
    return {
      config: defaultConfig(),
      warnings: [`statusline: invalid JSON in ${path}: ${String(error)}`],
    };
  }
}
