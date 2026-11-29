import { isCount, isRecord } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export type AskUserConfig = {
  /** Milliseconds to wait for the user; 0 disables the timeout. */
  readonly timeoutMs: number;
};

export type LoadResult = {
  readonly config: AskUserConfig;
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export const DEFAULT_TIMEOUT_MS = 600_000;

export function defaultConfig(): AskUserConfig {
  return { timeoutMs: DEFAULT_TIMEOUT_MS };
}

export function configPath(): string {
  return agentConfigPath('ask-user.json');
}

function fallback(...warnings: readonly string[]): LoadResult {
  return { config: defaultConfig(), warnings };
}

function readTimeout(value: unknown): { timeoutMs: number; warnings: string[] } {
  if (value === undefined) {
    return { timeoutMs: DEFAULT_TIMEOUT_MS, warnings: [] };
  }
  if (isCount(0)(value)) {
    return { timeoutMs: value, warnings: [] };
  }
  const invalid = `ask-user: timeoutMs must be an integer ≥ 0 (0 disables); using ${String(DEFAULT_TIMEOUT_MS)}`;
  return { timeoutMs: DEFAULT_TIMEOUT_MS, warnings: [invalid] };
}

function parse(value: unknown, path: string): LoadResult {
  if (!isRecord(value)) {
    return fallback(`ask-user: ${path} must contain a JSON object; defaults apply`);
  }
  const warnings = Object.keys(value)
    .filter((key) => key !== 'timeoutMs')
    .map((key) => `ask-user: unknown key ${key} in ${path} is ignored`);
  const timeout = readTimeout(value['timeoutMs']);
  return { config: { timeoutMs: timeout.timeoutMs }, warnings: [...warnings, ...timeout.warnings] };
}

/** Never throws: a missing file gives the defaults, anything else adds a warning. */
export const loadConfig = createConfigLoader({
  name: 'ask-user',
  defaultPath: configPath,
  parse,
  defaults: defaultConfig,
});
