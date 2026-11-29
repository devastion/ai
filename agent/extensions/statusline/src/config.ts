import { isCount, isSeconds, isStrings, readField } from '@devastion/pi-lib';
import type { FieldSpec } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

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

export type ConfigResult = {
  readonly config: StatuslineConfig;
  readonly warnings: readonly string[];
};

const MIN_PATH_CHARS = 2;
const KNOWN_KEYS = Object.keys(defaultConfig());

type Base = Pick<FieldSpec<unknown>, 'raw' | 'warn' | 'label'>;

function buildConfig(base: Base): StatuslineConfig {
  const defaults = defaultConfig();
  return {
    hideStatuses: readField({
      ...base,
      key: 'hideStatuses',
      guard: isStrings,
      expects: 'an array of strings',
      fallback: defaults.hideStatuses,
    }),
    pathMaxChars: readField({
      ...base,
      key: 'pathMaxChars',
      guard: isCount(MIN_PATH_CHARS),
      expects: `an integer >= ${String(MIN_PATH_CHARS)}`,
      fallback: defaults.pathMaxChars,
    }),
    maxSkills: readField({
      ...base,
      key: 'maxSkills',
      guard: isCount(0),
      expects: 'an integer >= 0',
      fallback: defaults.maxSkills,
    }),
    gitRefreshMs: readField({
      ...base,
      key: 'gitRefreshMs',
      guard: isCount(0),
      expects: 'an integer >= 0',
      fallback: defaults.gitRefreshMs,
    }),
    stopwatchWarnSec: readField({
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
    label: (name: string) => `statusline: ${source}: "${name}"`,
    raw: Object.fromEntries(Object.entries(raw)),
    warn: (message: string) => warnings.push(message),
  };
  return { config: buildConfig(base), warnings };
}

/** Reads the global file. A missing file is normal; any other failure falls back with a warning. */
export const loadConfig = createConfigLoader({
  name: 'statusline',
  defaultPath: () => agentConfigPath('statusline.json'),
  parse: validateConfig,
  defaults: defaultConfig,
});
