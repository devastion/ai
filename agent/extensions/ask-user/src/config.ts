import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';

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
  return join(getAgentDir(), 'ask-user.json');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fallback(...warnings: readonly string[]): LoadResult {
  return { config: defaultConfig(), warnings };
}

function parseJson(text: string, path: string): { json: Record<string, unknown> } | LoadResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error: unknown) {
    return fallback(`ask-user: ${path} is not valid JSON (${describe(error)}); defaults apply`);
  }
  return isRecord(json)
    ? { json }
    : fallback(`ask-user: ${path} must contain a JSON object; defaults apply`);
}

function readTimeout(value: unknown): { timeoutMs: number; warnings: string[] } {
  if (value === undefined) {
    return { timeoutMs: DEFAULT_TIMEOUT_MS, warnings: [] };
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return { timeoutMs: value, warnings: [] };
  }
  const invalid = `ask-user: timeoutMs must be an integer ≥ 0 (0 disables); using ${String(DEFAULT_TIMEOUT_MS)}`;
  return { timeoutMs: DEFAULT_TIMEOUT_MS, warnings: [invalid] };
}

function parse(text: string, path: string): LoadResult {
  const parsed = parseJson(text, path);
  if (!('json' in parsed)) {
    return parsed;
  }
  const { json } = parsed;
  const warnings = Object.keys(json)
    .filter((key) => key !== 'timeoutMs')
    .map((key) => `ask-user: unknown key ${key} in ${path} is ignored`);
  const timeout = readTimeout(json['timeoutMs']);
  return { config: { timeoutMs: timeout.timeoutMs }, warnings: [...warnings, ...timeout.warnings] };
}

/** Never throws: a missing file gives the defaults, anything else adds a warning. */
export async function loadConfig(path: string = configPath()): Promise<LoadResult> {
  try {
    return parse(await readFile(path, 'utf8'), path);
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { config: defaultConfig(), warnings: [] };
    }
    return fallback(`ask-user: cannot read ${path} (${describe(error)}); defaults apply`);
  }
}
