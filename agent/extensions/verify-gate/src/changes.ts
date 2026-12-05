import { createHash } from 'node:crypto';
import { join } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type ExecFn = ExtensionAPI['exec'];
export type StatFn = (
  path: string,
) => { readonly size: number; readonly mtimeMs: number } | undefined;

const GIT_TIMEOUT_MS = 5000;
const MAX_STATUS_PATHS = 10_000;
/** `XY ` before the path in a status entry. */
const STATUS_PREFIX_LENGTH = 3;
const RENAME_OR_COPY = /^(?:[RC]|.[RC])/u;
const STATUS_ARGS = [
  '--no-optional-locks',
  'status',
  '--porcelain=v1',
  '-z',
  '--untracked-files=all',
];

/** Paths in `status -z` output. A rename or copy entry `XY to` is followed by its source path. */
export function parsePorcelain(output: string): string[] {
  const entries = output.split('\0').filter((entry) => entry !== '');
  const paths: string[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i] ?? '';
    paths.push(entry.slice(STATUS_PREFIX_LENGTH));
    if (RENAME_OR_COPY.test(entry)) {
      i += 1;
      paths.push(entries[i] ?? '');
    }
  }
  return paths;
}

async function gitOutput(exec: ExecFn, cwd: string, args: string[]): Promise<string | undefined> {
  try {
    const result = await exec('git', args, { cwd, timeout: GIT_TIMEOUT_MS });
    return result.code === 0 && !result.truncated ? result.stdout : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A hash of the git status and of the size and mtime of every listed path, so that a file that is
 * already modified changes the fingerprint when it changes again. `undefined` outside a git
 * repository or when git fails.
 */
export async function fingerprint(
  exec: ExecFn,
  cwd: string,
  stat: StatFn,
): Promise<string | undefined> {
  const status = await gitOutput(exec, cwd, STATUS_ARGS);
  if (status === undefined) {
    return undefined;
  }
  // `status --porcelain` prints paths relative to the repository root, not to `cwd`.
  const top = await gitOutput(exec, cwd, ['rev-parse', '--show-toplevel']);
  if (top === undefined) {
    return undefined;
  }
  const paths = parsePorcelain(status);
  if (paths.length > MAX_STATUS_PATHS) {
    return undefined;
  }
  const root = top.trim();
  const hash = createHash('sha256').update(status);
  for (const path of paths) {
    const info = stat(join(root, path));
    hash.update(
      `\0${path}\0${info === undefined ? 'missing' : `${String(info.size)}:${String(info.mtimeMs)}`}`,
    );
  }
  return hash.digest('hex');
}

/** Rule 1: a successful edit or write. Rule 2: the fingerprint differs; needs both fingerprints. */
export function hasChanges(
  edited: boolean,
  before: string | undefined,
  after: string | undefined,
): boolean {
  return edited || (before !== undefined && after !== undefined && before !== after);
}
