import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export type Config = {
  /** Request capture is on by default whenever capture is switched on. */
  readonly captureRequest: boolean;
  readonly retentionDays: number;
  readonly maxEventsPerMessage: number;
  readonly maxBytesPerMessage: number;
};

export const DEFAULT_CONFIG: Config = {
  captureRequest: false,
  retentionDays: 3,
  maxEventsPerMessage: 20_000,
  maxBytesPerMessage: 20_971_520,
};

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/** Applies the keys of a parsed config file over the defaults; wrong types are reported. */
export function parseConfig(value: unknown): LoadedConfig {
  if (!isRecord(value)) {
    return {
      config: DEFAULT_CONFIG,
      warnings: ['debug-provider.json: expected an object; using defaults'],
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
    warnings.push(`debug-provider.json: invalid "${key}"; using ${String(fallback)}`);
    return fallback;
  }
  const config: Config = {
    captureRequest: pick('captureRequest', DEFAULT_CONFIG.captureRequest, isBoolean),
    retentionDays: pick('retentionDays', DEFAULT_CONFIG.retentionDays, isPositiveInteger),
    maxEventsPerMessage: pick(
      'maxEventsPerMessage',
      DEFAULT_CONFIG.maxEventsPerMessage,
      isPositiveInteger,
    ),
    maxBytesPerMessage: pick(
      'maxBytesPerMessage',
      DEFAULT_CONFIG.maxBytesPerMessage,
      isPositiveInteger,
    ),
  };
  return { config, warnings };
}

/** Reads the global config file (`<agent dir>/debug-provider.json`); a missing file means defaults. */
export const loadConfig = createConfigLoader({
  name: 'debug-provider.json',
  defaultPath: () => agentConfigPath('debug-provider.json'),
  parse: parseConfig,
  defaults: () => DEFAULT_CONFIG,
});
