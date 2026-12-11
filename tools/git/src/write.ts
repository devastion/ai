import { runGit } from './run.ts';
import type { OperationName } from './state.ts';
import type { RunOptions } from './run.ts';
import { diffStat } from './query.ts';
import type { FileStat } from './parse/numstat.ts';

interface Done {
  ok: true;
}

interface Failed {
  ok: false;
  error: string;
}

export type Outcome = Done | Failed;

async function step(
  cwd: string,
  args: ReadonlyArray<string>,
  options: RunOptions = {},
  input?: string,
): Promise<Outcome> {
  const run = await runGit(cwd, args, { ...options, input });
  return run.ok
    ? { ok: true }
    : { ok: false, error: run.stderr || `git ${args[0] ?? ''} failed` };
}

export function stagePaths(
  cwd: string,
  paths: ReadonlyArray<string>,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, ['add', '--', ...paths], options);
}

export async function unstagePaths(
  cwd: string,
  paths: ReadonlyArray<string>,
  options?: RunOptions,
): Promise<Outcome> {
  const head = await runGit(
    cwd,
    ['rev-parse', '--verify', '--quiet', 'HEAD'],
    options,
  );
  if (!head.ok) {
    return step(
      cwd,
      ['rm', '--cached', '-r', '--quiet', '--', ...paths],
      options,
    );
  }
  return step(cwd, ['restore', '--staged', '--', ...paths], options);
}

export async function applyPatchToIndex(
  cwd: string,
  patch: string,
  options?: RunOptions,
): Promise<Outcome> {
  const check = await step(
    cwd,
    ['apply', '--cached', '--check', '-'],
    options,
    patch,
  );
  if (!check.ok) {
    return check;
  }
  return step(cwd, ['apply', '--cached', '-'], options, patch);
}

export function stagedStat(
  cwd: string,
  options?: RunOptions,
): Promise<
  { ok: true; value: Array<FileStat> } | { ok: false; error: string }
> {
  return diffStat(cwd, { staged: true }, options);
}

export async function commitStaged(
  cwd: string,
  message: string,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, ['commit', '--cleanup=strip', '-F', '-'], options, message);
}

export async function isClean(
  cwd: string,
  options?: RunOptions,
): Promise<boolean> {
  const run = await runGit(
    cwd,
    ['status', '--porcelain', '--untracked-files=no'],
    options,
  );
  return run.ok && run.stdout.trim() === '';
}

export function mergeFrom(
  cwd: string,
  base: string,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, ['merge', '--no-edit', base], options);
}

export function continueOperation(
  cwd: string,
  name: OperationName,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, [name, '--continue'], options);
}

export function abortOperation(
  cwd: string,
  name: OperationName,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, [name, '--abort'], options);
}

export function skipRebase(
  cwd: string,
  options?: RunOptions,
): Promise<Outcome> {
  return step(cwd, ['rebase', '--skip'], options);
}
