import { isCount, isPositive, isRecord, orUndefined } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export type Config = {
  readonly enabled: boolean;
  readonly requireReadBeforeWrite: boolean;
  readonly maxTrackedFiles: number;
  readonly maxFileSizeMB: number;
};

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  requireReadBeforeWrite: true,
  maxTrackedFiles: 1000,
  maxFileSizeMB: 5,
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

export const CONFIG_FILE = 'edit-safety.json';

export function configPath(): string {
  return agentConfigPath(CONFIG_FILE);
}

const positive = orUndefined(isPositive);
const positiveInteger = orUndefined(isCount(1));

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

type Reader = { readonly key: keyof Config; readonly parse: (value: unknown) => unknown };

const READERS: readonly Reader[] = [
  { key: 'enabled', parse: (v) => bool(v) },
  { key: 'requireReadBeforeWrite', parse: (v) => bool(v) },
  { key: 'maxTrackedFiles', parse: (v) => positiveInteger(v) },
  { key: 'maxFileSizeMB', parse: (v) => positive(v) },
];

/** Validates the config file. Invalid keys are dropped with a warning; this never throws. */
export function parseConfig(raw: unknown, source: string): LoadedConfig {
  if (!isRecord(raw)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: [`edit-safety: ${source} must contain a JSON object`],
    };
  }
  const partial: Record<string, unknown> = {};
  const warnings: string[] = [];
  for (const reader of READERS) {
    if (reader.key in raw) {
      const value = reader.parse(raw[reader.key]);
      if (value === undefined) {
        warnings.push(`edit-safety: ${source}: invalid ${reader.key}, using the default`);
      } else {
        partial[reader.key] = value;
      }
    }
  }
  return { config: { ...DEFAULT_CONFIG, ...partial }, warnings };
}

export const loadConfig = createConfigLoader({
  name: 'edit-safety',
  defaultPath: configPath,
  parse: parseConfig,
  defaults: () => DEFAULT_CONFIG,
});
