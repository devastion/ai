import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

export type SshConfig = {
  readonly connectTimeoutSec: number;
  readonly controlPersistSec: number;
  readonly operationTimeoutSec: number;
  readonly extraSshArgs: readonly string[];
};

export type LoadResult = {
  readonly config: SshConfig;
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export function defaultConfig(): SshConfig {
  return {
    connectTimeoutSec: 10,
    controlPersistSec: 60,
    operationTimeoutSec: 30,
    extraSshArgs: [],
  };
}

export function configPath(): string {
  return agentConfigPath('ssh.json');
}

const WEAKENS_HOST_CHECKS = [
  /stricthostkeychecking\s*[= ]\s*(?:no|off|false)\b/iu,
  /userknownhostsfile\s*[= ]\s*\/dev\/null/iu,
];

function weakensHostChecks(arg: string): boolean {
  return WEAKENS_HOST_CHECKS.some((pattern) => pattern.test(arg));
}

/** Drops args that disable host-key checks, together with a `-o` that introduced them. */
export function filterSshArgs(args: readonly string[]): { args: string[]; rejected: string[] } {
  const kept: string[] = [];
  const rejected: string[] = [];
  for (const arg of args) {
    if (weakensHostChecks(arg)) {
      rejected.push(arg);
      if (kept.at(-1) === '-o') {
        kept.pop();
      }
    } else {
      kept.push(arg);
    }
  }
  return { args: kept, rejected };
}

type IntegerKey = 'connectTimeoutSec' | 'controlPersistSec' | 'operationTimeoutSec';

const MINIMUM: Record<IntegerKey, number> = {
  connectTimeoutSec: 1,
  controlPersistSec: 0,
  operationTimeoutSec: 1,
};

function readInteger(json: Record<string, unknown>, key: IntegerKey, warnings: string[]): number {
  const fallback = defaultConfig()[key];
  const value = json[key];
  const min = MINIMUM[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= min) {
    return value;
  }
  warnings.push(`ssh: ${key} must be an integer ≥ ${String(min)}; using ${String(fallback)}`);
  return fallback;
}

function readArgs(raw: unknown, warnings: string[]): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw) || !raw.every((entry): entry is string => typeof entry === 'string')) {
    warnings.push('ssh: extraSshArgs must be an array of strings; ignoring it');
    return [];
  }
  const { args, rejected } = filterSshArgs(raw);
  for (const arg of rejected) {
    warnings.push(`ssh: extraSshArgs entry "${arg}" would disable host-key checks; ignored`);
  }
  return args;
}

/** Validates a parsed `ssh.json`. Invalid values fall back to their defaults with a warning. */
export function parseConfig(json: unknown, path: string): LoadResult {
  if (!isRecord(json)) {
    return {
      config: defaultConfig(),
      warnings: [`ssh: ${path} must contain a JSON object; defaults apply`],
    };
  }
  const warnings: string[] = [];
  return {
    config: {
      connectTimeoutSec: readInteger(json, 'connectTimeoutSec', warnings),
      controlPersistSec: readInteger(json, 'controlPersistSec', warnings),
      operationTimeoutSec: readInteger(json, 'operationTimeoutSec', warnings),
      extraSshArgs: readArgs(json['extraSshArgs'], warnings),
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
      return defaults(`ssh: cannot read ${path} (${describeError(file.error)}); defaults apply`);
    }
    case 'invalid': {
      return defaults(
        `ssh: ${path} is not valid JSON (${describeError(file.error)}); defaults apply`,
      );
    }
    default: {
      return file satisfies never;
    }
  }
}
