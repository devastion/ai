import { isCount, isRecord, isSeconds } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export type Config = {
  readonly maxProcesses: number;
  readonly bufferLines: number;
  readonly stopGraceSec: number;
  readonly defaultReadyTimeoutSec: number;
  /** Added to the child environment; overrides the defaults `FORCE_COLOR`, `NO_COLOR`, `CI`. */
  readonly env: Readonly<Record<string, string>>;
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

export const DEFAULT_CONFIG: Config = {
  maxProcesses: 8,
  bufferLines: 5000,
  stopGraceSec: 5,
  defaultReadyTimeoutSec: 60,
  env: {},
};

export const CONFIG_FILE = 'process.json';
const NAME = 'process';
const MAX_READY_TIMEOUT_SEC = 600;
const KEYS = new Set(Object.keys(DEFAULT_CONFIG));

export function configPath(): string {
  return agentConfigPath(CONFIG_FILE);
}

function readyTimeout(value: unknown): value is number {
  return typeof value === 'number' && value >= 1 && value <= MAX_READY_TIMEOUT_SEC;
}

const POSITIVE_INT: NumberSpec = { guard: isCount(1), expects: 'an integer >= 1' };
const SECONDS: NumberSpec = { guard: isSeconds, expects: 'a number >= 0' };
const READY_TIMEOUT: NumberSpec = { guard: readyTimeout, expects: 'a number from 1 to 600' };

type NumberKey = 'maxProcesses' | 'bufferLines' | 'stopGraceSec' | 'defaultReadyTimeoutSec';

type NumberSpec = {
  readonly guard: (value: unknown) => value is number;
  readonly expects: string;
};

function readNumber(
  raw: Readonly<Record<string, unknown>>,
  key: NumberKey,
  spec: NumberSpec,
  warnings: string[],
): number {
  const fallback = DEFAULT_CONFIG[key];
  const value = raw[key];
  if (value === undefined) {
    return fallback;
  }
  if (spec.guard(value)) {
    return value;
  }
  warnings.push(`${NAME}: "${key}" must be ${spec.expects}; using ${String(fallback)}`);
  return fallback;
}

function readEnv(
  raw: Readonly<Record<string, unknown>>,
  warnings: string[],
): Record<string, string> {
  const value = raw['env'];
  if (value === undefined) {
    return {};
  }
  if (!isRecord(value)) {
    warnings.push(`${NAME}: "env" must be an object of strings; ignoring it`);
    return {};
  }
  const env: Record<string, string> = {};
  for (const [name, item] of Object.entries(value)) {
    if (typeof item === 'string') {
      env[name] = item;
    } else {
      warnings.push(`${NAME}: "env.${name}" must be a string; ignoring it`);
    }
  }
  return env;
}

export function parseConfig(value: unknown, path: string): LoadedConfig {
  if (!isRecord(value)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: [`${NAME}: ${path} must hold a JSON object; using defaults`],
    };
  }
  const warnings = Object.keys(value)
    .filter((key) => !KEYS.has(key))
    .map((key) => `${NAME}: unknown key "${key}" in ${path}; ignoring it`);
  return {
    config: {
      maxProcesses: readNumber(value, 'maxProcesses', POSITIVE_INT, warnings),
      bufferLines: readNumber(value, 'bufferLines', POSITIVE_INT, warnings),
      stopGraceSec: readNumber(value, 'stopGraceSec', SECONDS, warnings),
      defaultReadyTimeoutSec: readNumber(value, 'defaultReadyTimeoutSec', READY_TIMEOUT, warnings),
      env: readEnv(value, warnings),
    },
    warnings,
  };
}

/** Reads the global config. Never throws: problems become warnings and defaults apply. */
export const loadConfig = createConfigLoader({
  name: NAME,
  defaultPath: configPath,
  parse: parseConfig,
  defaults: () => DEFAULT_CONFIG,
});
