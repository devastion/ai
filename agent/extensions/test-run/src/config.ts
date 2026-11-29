import { isRecord, isStrings } from '@devastion/pi-lib';
import { createLayeredConfigLoader } from '@devastion/pi-lib/config';

import { isRunnerName } from './types.ts';
import type { RunnerName } from './types.ts';

export type Config = {
  readonly maxFailures: number;
  readonly messageLines: number;
  readonly defaultTimeoutSec: number;
};

export const MAX_TIMEOUT_SEC = 1800;

export const DEFAULT_CONFIG: Config = {
  maxFailures: 20,
  messageLines: 8,
  defaultTimeoutSec: 600,
};

type Layer = { -readonly [K in keyof Config]?: Config[K] };

const MAX_LIST = 500;

function integerIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

const READERS: ReadonlyArray<{
  readonly key: keyof Config;
  readonly parse: (value: unknown) => number | undefined;
}> = [
  { key: 'maxFailures', parse: (v) => integerIn(v, 1, MAX_LIST) },
  { key: 'messageLines', parse: (v) => integerIn(v, 1, MAX_LIST) },
  { key: 'defaultTimeoutSec', parse: (v) => integerIn(v, 1, MAX_TIMEOUT_SEC) },
];

/** Validates one config file. Invalid keys are dropped with a warning; this never throws. */
export function parseConfigFile(
  raw: unknown,
  source: string,
): { readonly partial: Layer; readonly warnings: string[] } {
  if (!isRecord(raw)) {
    return { partial: {}, warnings: [`test-run: ${source} must contain a JSON object`] };
  }
  const partial: Layer = {};
  const warnings: string[] = [];
  for (const { key, parse } of READERS) {
    if (key in raw) {
      const value = parse(raw[key]);
      if (value === undefined) {
        warnings.push(`test-run: ${source}: invalid ${key}, using the default`);
      } else {
        partial[key] = value;
      }
    }
  }
  return { partial, warnings };
}

export const loadConfig = createLayeredConfigLoader({
  name: 'test-run',
  base: DEFAULT_CONFIG,
  parse: parseConfigFile,
  merge: (base, layer) => ({ ...base, ...layer }),
});

/** `<cwd>/.pi/test-run.json`: replaces detection with an explicit command. Trusted projects only. */
export type Override = {
  /** Selects the report format, the name flag and the parser. */
  readonly runner: RunnerName;
  /** Words; `{report}` and `{targets}` are replaced. */
  readonly command: readonly string[];
  readonly cwd: string | undefined;
  readonly env: Readonly<Record<string, string>>;
};

export const OVERRIDE_PATH = '.pi/test-run.json';

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export type ParsedOverride =
  | { readonly kind: 'ok'; readonly override: Override }
  | { readonly kind: 'invalid'; readonly error: string };

function invalid(reason: string): ParsedOverride {
  return { kind: 'invalid', error: `${OVERRIDE_PATH}: ${reason}` };
}

function parseEnv(value: unknown): Record<string, string> | string {
  if (value === undefined) {
    return {};
  }
  if (!isRecord(value)) {
    return 'env must be an object of strings';
  }
  const env: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!ENV_KEY.test(key)) {
      return `env key "${key}" is not a valid variable name`;
    }
    if (typeof item !== 'string') {
      return `env value of "${key}" must be a string`;
    }
    env[key] = item;
  }
  return env;
}

/** Validates the override file. An invalid file is an error, not a silent fallback to detection. */
export function parseOverride(raw: unknown): ParsedOverride {
  if (!isRecord(raw)) {
    return invalid('must contain a JSON object');
  }
  const { runner, command, cwd } = raw;
  if (!isRunnerName(runner)) {
    return invalid('runner must be one of vitest, jest, node, pytest');
  }
  if (!isStrings(command) || command.length === 0 || command.some((word) => word === '')) {
    return invalid('command must be a non-empty array of non-empty strings');
  }
  if (cwd !== undefined && (typeof cwd !== 'string' || cwd === '')) {
    return invalid('cwd must be a non-empty string');
  }
  const env = parseEnv(raw['env']);
  if (typeof env === 'string') {
    return invalid(env);
  }
  return { kind: 'ok', override: { runner, command, cwd, env } };
}
