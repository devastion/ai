import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

export type CheckpointConfig = {
  readonly enabled: boolean;
  readonly maxFileSizeMB: number;
  readonly maxFiles: number;
  readonly gitTimeoutMs: number;
  readonly keepPerSession: number;
  readonly maxAgeDays: number;
  readonly extraExcludes: readonly string[];
  readonly fileChangingTools: readonly string[];
};

export type LoadResult = {
  readonly config: CheckpointConfig;
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export function defaultConfig(): CheckpointConfig {
  return {
    enabled: true,
    maxFileSizeMB: 5,
    maxFiles: 20_000,
    gitTimeoutMs: 10_000,
    keepPerSession: 100,
    maxAgeDays: 14,
    extraExcludes: [],
    fileChangingTools: ['write', 'edit', 'bash'],
  };
}

export function configPath(): string {
  return agentConfigPath('checkpoint.json');
}

type NumberKey = 'maxFileSizeMB' | 'maxFiles' | 'gitTimeoutMs' | 'keepPerSession' | 'maxAgeDays';

const MINIMUM: Record<NumberKey, number> = {
  maxFileSizeMB: 1,
  maxFiles: 1,
  gitTimeoutMs: 1,
  keepPerSession: 1,
  maxAgeDays: 1,
};

function readNumber(json: Record<string, unknown>, key: NumberKey, warnings: string[]): number {
  const fallback = defaultConfig()[key];
  const value = json[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= MINIMUM[key]) {
    return value;
  }
  warnings.push(
    `checkpoint: ${key} must be an integer ≥ ${String(MINIMUM[key])}; using ${String(fallback)}`,
  );
  return fallback;
}

function readStrings(
  json: Record<string, unknown>,
  key: 'extraExcludes' | 'fileChangingTools',
  warnings: string[],
): readonly string[] {
  const fallback = defaultConfig()[key];
  const value = json[key];
  if (value === undefined) {
    return fallback;
  }
  if (Array.isArray(value) && value.every((entry): entry is string => typeof entry === 'string')) {
    return value;
  }
  warnings.push(`checkpoint: ${key} must be an array of strings; using the default`);
  return fallback;
}

function readEnabled(json: Record<string, unknown>, warnings: string[]): boolean {
  const value = json['enabled'];
  if (value === undefined) {
    return true;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  warnings.push('checkpoint: enabled must be true or false; using true');
  return true;
}

/** Validates a parsed `checkpoint.json`. Each invalid key falls back to its default with a warning. */
export function parseConfig(json: unknown, path: string): LoadResult {
  if (!isRecord(json)) {
    return {
      config: defaultConfig(),
      warnings: [`checkpoint: ${path} must contain a JSON object; defaults apply`],
    };
  }
  const warnings: string[] = [];
  return {
    config: {
      enabled: readEnabled(json, warnings),
      maxFileSizeMB: readNumber(json, 'maxFileSizeMB', warnings),
      maxFiles: readNumber(json, 'maxFiles', warnings),
      gitTimeoutMs: readNumber(json, 'gitTimeoutMs', warnings),
      keepPerSession: readNumber(json, 'keepPerSession', warnings),
      maxAgeDays: readNumber(json, 'maxAgeDays', warnings),
      extraExcludes: readStrings(json, 'extraExcludes', warnings),
      fileChangingTools: readStrings(json, 'fileChangingTools', warnings),
    },
    warnings,
  };
}

function defaults(warning?: string): LoadResult {
  return { config: defaultConfig(), warnings: warning === undefined ? [] : [warning] };
}

/** Reads the global config. A missing file gives the defaults; nothing here throws. */
export async function loadConfig(path = configPath()): Promise<LoadResult> {
  const file = await readJsonFile(path);
  switch (file.kind) {
    case 'ok': {
      return parseConfig(file.value, path);
    }
    case 'missing': {
      return defaults();
    }
    case 'unreadable': {
      return defaults(
        `checkpoint: cannot read ${path} (${describeError(file.error)}); defaults apply`,
      );
    }
    case 'invalid': {
      return defaults(
        `checkpoint: ${path} is not valid JSON (${describeError(file.error)}); defaults apply`,
      );
    }
    default: {
      return file satisfies never;
    }
  }
}
