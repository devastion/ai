import { isCount, isSeconds, isStrings } from '@devastion/pi-lib';
import { readJsonFile } from '@devastion/pi-lib/config';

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

/** Reads the global file. A missing file is normal; any other failure falls back with a warning. */
export async function loadConfig(path: string): Promise<ConfigResult> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return validateConfig(file.value, path);
    }
    case 'missing': {
      return { config: defaultConfig(), warnings: [] };
    }
    case 'unreadable': {
      return {
        config: defaultConfig(),
        warnings: [`statusline: cannot read ${path}: ${String(file.error)}`],
      };
    }
    case 'invalid': {
      return {
        config: defaultConfig(),
        warnings: [`statusline: invalid JSON in ${path}: ${String(file.error)}`],
      };
    }
    default: {
      return file satisfies never;
    }
  }
}
