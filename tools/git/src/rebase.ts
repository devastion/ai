import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';
import { abortOperation, continueOperation, skipRebase } from './write.ts';
import type { Outcome } from './write.ts';

export interface RebasePlan {
  commits: number;
  published: number;
}

async function count(
  cwd: string,
  args: ReadonlyArray<string>,
  options?: RunOptions,
): Promise<number> {
  const run = await runGit(cwd, ['rev-list', '--count', ...args], options);
  return run.ok ? Number(run.stdout.trim()) : 0;
}

export async function rebasePlan(
  cwd: string,
  base: string,
  options: RunOptions = {},
): Promise<RebasePlan> {
  const commits = await count(cwd, [`${base}..HEAD`], options);
  const unpublished = await count(
    cwd,
    [`${base}..HEAD`, '--not', '--remotes'],
    options,
  );
  return { commits, published: commits - unpublished };
}

export function backupRef(
  namespace: string,
  branch: string,
  now: Date = new Date(),
): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replaceAll(':', '-');
  return `refs/${namespace}/backup/${branch}/${stamp}`;
}

export async function makeBackup(
  cwd: string,
  ref: string,
  options?: RunOptions,
): Promise<Outcome> {
  const run = await runGit(cwd, ['update-ref', ref, 'HEAD'], options);
  return run.ok ? { ok: true } : { ok: false, error: run.stderr };
}

export async function rebaseOnto(
  cwd: string,
  base: string,
  autosquash: boolean,
  options?: RunOptions,
): Promise<Outcome> {
  const run = await runGit(
    cwd,
    ['rebase', ...(autosquash ? ['--autosquash'] : []), base],
    options,
  );
  return run.ok ? { ok: true } : { ok: false, error: run.stderr || run.stdout };
}

export function continueRebase(
  cwd: string,
  options?: RunOptions,
): Promise<Outcome> {
  return continueOperation(cwd, 'rebase', options);
}

export function abortRebase(
  cwd: string,
  options?: RunOptions,
): Promise<Outcome> {
  return abortOperation(cwd, 'rebase', options);
}

export function skipCurrent(
  cwd: string,
  options?: RunOptions,
): Promise<Outcome> {
  return skipRebase(cwd, options);
}

export async function latestBackup(
  cwd: string,
  namespace: string,
  branch: string,
  options?: RunOptions,
): Promise<string | undefined> {
  const run = await runGit(
    cwd,
    [
      'for-each-ref',
      '--sort=-creatordate',
      '--format=%(refname)',
      `refs/${namespace}/backup/${branch}/`,
    ],
    options,
  );
  return run.ok
    ? run.stdout.split('\n').find((line) => line !== '')
    : undefined;
}

export async function undoRebase(
  cwd: string,
  ref: string,
  options?: RunOptions,
): Promise<Outcome> {
  const run = await runGit(cwd, ['reset', '--keep', ref], options);
  return run.ok ? { ok: true } : { ok: false, error: run.stderr };
}
