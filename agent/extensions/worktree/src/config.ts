import { isRecord } from '@devastion/pi-lib';
import { agentConfigPath, describeError, readJsonFile } from '@devastion/pi-lib/config';

export type Config = {
  /** Empty means `<parent of repo root>/<repo name>.worktrees`. */
  readonly root: string;
  readonly branchPrefix: string;
  /** Commands to run in a new worktree, each `[program, ...args]`. */
  readonly setup: ReadonlyArray<readonly string[]>;
  /** Files to copy from the main checkout, relative paths. */
  readonly copy: readonly string[];
};

export const DEFAULT_CONFIG: Config = { root: '', branchPrefix: 'wt/', setup: [], copy: [] };

export type LoadedConfig = { readonly config: Config; readonly warnings: readonly string[] };

export const CONFIG_FILE = 'worktree.json';

function strings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items: unknown[] = value;
  return items.every((item) => typeof item === 'string' && item !== '')
    ? items.filter((item): item is string => typeof item === 'string')
    : undefined;
}

function commands(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items: unknown[] = value;
  const parsed = items.map((item) => strings(item));
  const valid = parsed.filter((item): item is string[] => item !== undefined && item.length > 0);
  return valid.length === parsed.length ? valid : undefined;
}

/** Validates the config. Invalid keys are dropped with a warning; this never throws. */
export function parseConfig(raw: unknown, source: string): LoadedConfig {
  if (!isRecord(raw)) {
    return { config: DEFAULT_CONFIG, warnings: [`worktree: ${source} must contain a JSON object`] };
  }
  const warnings: string[] = [];
  const record = raw;
  function pick<T>(key: string, parse: (value: unknown) => T | undefined, fallback: T): T {
    if (!(key in record)) {
      return fallback;
    }
    const value = parse(record[key]);
    if (value === undefined) {
      warnings.push(`worktree: ${source}: invalid ${key}, using the default`);
      return fallback;
    }
    return value;
  }
  const config: Config = {
    root: pick('root', (v) => (typeof v === 'string' ? v : undefined), DEFAULT_CONFIG.root),
    branchPrefix: pick(
      'branchPrefix',
      (v) => (typeof v === 'string' && v !== '' ? v : undefined),
      DEFAULT_CONFIG.branchPrefix,
    ),
    setup: pick('setup', (v) => commands(v), DEFAULT_CONFIG.setup),
    copy: pick('copy', (v) => strings(v), DEFAULT_CONFIG.copy),
  };
  return { config, warnings };
}

/** Reads the global config (worktree spec §7). */
export async function loadConfig(
  path: string = agentConfigPath(CONFIG_FILE),
): Promise<LoadedConfig> {
  const file = await readJsonFile(path);
  if (file.kind === 'missing') {
    return { config: DEFAULT_CONFIG, warnings: [] };
  }
  if (file.kind !== 'ok') {
    return {
      config: DEFAULT_CONFIG,
      warnings: [`worktree: cannot read ${path}: ${describeError(file.error)}`],
    };
  }
  return parseConfig(file.value, path);
}
