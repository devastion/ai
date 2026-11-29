import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

export type HandoffConfig = {
  /** Let the user edit the brief before the new session starts. */
  readonly review: boolean;
  /** Send the seed as a user message instead of placing it in the editor. */
  readonly autoSend: boolean;
  /** Estimated tokens (characters / 4) of conversation text sent to the writer. */
  readonly maxInputTokens: number;
  /** Milliseconds to wait for the writer. */
  readonly timeoutMs: number;
};

export type LoadResult = {
  readonly config: HandoffConfig;
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export function defaultConfig(): HandoffConfig {
  return { review: true, autoSend: false, maxInputTokens: 100_000, timeoutMs: 120_000 };
}

export function configPath(): string {
  return agentConfigPath('handoff.json');
}

function fallback(...warnings: readonly string[]): LoadResult {
  return { config: defaultConfig(), warnings };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function readBoolean(
  source: Record<string, unknown>,
  key: 'review' | 'autoSend',
  warnings: string[],
): boolean {
  const fallbackValue = defaultConfig()[key];
  const raw = source[key];
  if (raw === undefined) {
    return fallbackValue;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  warnings.push(`handoff: ${key} must be a boolean; using ${String(fallbackValue)}`);
  return fallbackValue;
}

function readCount(
  source: Record<string, unknown>,
  key: 'maxInputTokens' | 'timeoutMs',
  warnings: string[],
): number {
  const fallbackValue = defaultConfig()[key];
  const raw = source[key];
  if (raw === undefined) {
    return fallbackValue;
  }
  if (isPositiveInteger(raw)) {
    return raw;
  }
  warnings.push(`handoff: ${key} must be a positive integer; using ${String(fallbackValue)}`);
  return fallbackValue;
}

function parse(value: unknown, path: string): LoadResult {
  if (!isRecord(value)) {
    return fallback(`handoff: ${path} must contain a JSON object; defaults apply`);
  }
  const defaults = defaultConfig();
  const warnings: string[] = [];
  const known = new Set(Object.keys(defaults));
  for (const key of Object.keys(value)) {
    if (!known.has(key)) {
      warnings.push(`handoff: unknown key ${key} in ${path} is ignored`);
    }
  }
  const config: HandoffConfig = {
    review: readBoolean(value, 'review', warnings),
    autoSend: readBoolean(value, 'autoSend', warnings),
    maxInputTokens: readCount(value, 'maxInputTokens', warnings),
    timeoutMs: readCount(value, 'timeoutMs', warnings),
  };
  return { config, warnings };
}

/** Never throws: a missing file gives the defaults, anything else adds a warning. */
export async function loadConfig(path: string = configPath()): Promise<LoadResult> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return parse(file.value, path);
    }
    case 'missing': {
      return fallback();
    }
    case 'unreadable': {
      return fallback(
        `handoff: cannot read ${path} (${describeError(file.error)}); defaults apply`,
      );
    }
    case 'invalid': {
      return fallback(
        `handoff: ${path} is not valid JSON (${describeError(file.error)}); defaults apply`,
      );
    }
    default: {
      return file satisfies never;
    }
  }
}
