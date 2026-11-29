import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

export type Config = {
  readonly enabled: boolean;
  readonly retentionDays: number;
  readonly recordBashSubcommand: boolean;
};

export const DEFAULT_CONFIG: Config = {
  enabled: true,
  retentionDays: 90,
  recordBashSubcommand: true,
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

/** Applies the keys of a parsed config file over the defaults; wrong types are reported. */
export function parseConfig(value: unknown): LoadedConfig {
  if (!isRecord(value)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: ['metrics.json: expected an object; using defaults'],
    };
  }
  const warnings: string[] = [];
  const source: Readonly<Record<string, unknown>> = value;
  function pick<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
    const raw = source[key];
    if (raw === undefined) {
      return fallback;
    }
    if (valid(raw)) {
      return raw;
    }
    warnings.push(`metrics.json: invalid "${key}"; using ${String(fallback)}`);
    return fallback;
  }
  const config: Config = {
    enabled: pick('enabled', DEFAULT_CONFIG.enabled, (v): v is boolean => typeof v === 'boolean'),
    retentionDays: pick(
      'retentionDays',
      DEFAULT_CONFIG.retentionDays,
      (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1,
    ),
    recordBashSubcommand: pick(
      'recordBashSubcommand',
      DEFAULT_CONFIG.recordBashSubcommand,
      (v): v is boolean => typeof v === 'boolean',
    ),
  };
  return { config, warnings };
}

/** Reads the global config file (`<agent dir>/metrics.json`); a missing file means defaults. */
export async function loadConfig(
  path: string = agentConfigPath('metrics.json'),
): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return parseConfig(file.value);
    }
    case 'missing': {
      return { config: DEFAULT_CONFIG, warnings: [] };
    }
    case 'unreadable':
    case 'invalid': {
      return {
        config: DEFAULT_CONFIG,
        warnings: [`metrics.json: ${describeError(file.error)}; using defaults`],
      };
    }
    default: {
      return { config: DEFAULT_CONFIG, warnings: [] };
    }
  }
}
