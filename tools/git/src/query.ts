import { parseBlame } from './parse/blame.ts';
import type { BlameLine } from './parse/blame.ts';
import { BRANCH_FORMAT, parseBranches } from './parse/branch.ts';
import type { Branch } from './parse/branch.ts';
import { LOG_FORMAT, parseLog } from './parse/log.ts';
import type { Commit } from './parse/log.ts';
import { parseNumstat } from './parse/numstat.ts';
import type { FileStat } from './parse/numstat.ts';
import { parseStatus } from './parse/status.ts';
import type { RepoStatus } from './parse/status.ts';
import { parseWorktrees } from './parse/worktrees.ts';
import type { LinkedWorktree } from './parse/worktrees.ts';
import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';

export type Query<T> = { ok: true; value: T } | { ok: false; error: string };

async function query<T>(
  cwd: string,
  args: ReadonlyArray<string>,
  parse: (stdout: string) => T,
  options: RunOptions = {},
): Promise<Query<T>> {
  const run = await runGit(cwd, args, options);
  if (!run.ok) {
    return { ok: false, error: run.stderr || `git ${args[0] ?? ''} failed` };
  }
  return { ok: true, value: parse(run.stdout) };
}

export function status(
  cwd: string,
  options?: RunOptions,
): Promise<Query<RepoStatus>> {
  return query(
    cwd,
    ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal'],
    parseStatus,
    options,
  );
}

export function log(
  cwd: string,
  args: {
    ref?: string;
    range?: string;
    paths?: ReadonlyArray<string>;
    limit: number;
    author?: string;
    since?: string;
  },
  options?: RunOptions,
): Promise<Query<Array<Commit>>> {
  const revision = args.range ?? args.ref ?? 'HEAD';
  return query(
    cwd,
    [
      'log',
      `--max-count=${args.limit}`,
      `--format=${LOG_FORMAT}`,
      '-z',
      ...(args.author === undefined ? [] : [`--author=${args.author}`]),
      ...(args.since === undefined ? [] : [`--since=${args.since}`]),
      revision,
      ...(args.paths === undefined || args.paths.length === 0
        ? []
        : ['--', ...args.paths]),
    ],
    parseLog,
    options,
  );
}

export interface ShowResult {
  commit: Commit;
  files: Array<FileStat>;
}

export async function show(
  cwd: string,
  ref: string,
  options?: RunOptions,
): Promise<Query<ShowResult>> {
  const run = await runGit(
    cwd,
    ['show', '--numstat', '-z', `--format=${LOG_FORMAT}`, ref],
    options,
  );
  if (!run.ok) {
    return { ok: false, error: run.stderr || `cannot show ${ref}` };
  }
  const [header = '', ...rest] = run.stdout.split('\0');
  const [commit] = parseLog(header);
  if (commit === undefined) {
    return { ok: false, error: `cannot show ${ref}` };
  }
  return { ok: true, value: { commit, files: parseNumstat(rest.join('\0')) } };
}

export function diffStat(
  cwd: string,
  args: { staged: boolean; revision?: string; paths?: ReadonlyArray<string> },
  options?: RunOptions,
): Promise<Query<Array<FileStat>>> {
  return query(
    cwd,
    [
      'diff',
      '--numstat',
      '-z',
      ...(args.staged ? ['--cached'] : []),
      ...(args.revision === undefined ? [] : [args.revision]),
      ...(args.paths === undefined || args.paths.length === 0
        ? []
        : ['--', ...args.paths]),
    ],
    parseNumstat,
    options,
  );
}

export function diffPatch(
  cwd: string,
  args: { staged: boolean; revision?: string; paths?: ReadonlyArray<string> },
  options?: RunOptions,
): Promise<Query<string>> {
  return query(
    cwd,
    [
      'diff',
      '--no-ext-diff',
      '--patch',
      ...(args.staged ? ['--cached'] : []),
      ...(args.revision === undefined ? [] : [args.revision]),
      ...(args.paths === undefined || args.paths.length === 0
        ? []
        : ['--', ...args.paths]),
    ],
    (stdout) => stdout,
    options,
  );
}

export function blame(
  cwd: string,
  args: { path: string; start?: number; end?: number; ref?: string },
  options?: RunOptions,
): Promise<Query<Array<BlameLine>>> {
  const range =
    args.start === undefined
      ? []
      : [`-L${args.start},${args.end ?? args.start}`];
  return query(
    cwd,
    [
      'blame',
      '--porcelain',
      ...range,
      ...(args.ref === undefined ? [] : [args.ref]),
      '--',
      args.path,
    ],
    parseBlame,
    options,
  );
}

export function branches(
  cwd: string,
  options?: RunOptions,
): Promise<Query<Array<Branch>>> {
  return query(
    cwd,
    ['for-each-ref', 'refs/heads', `--format=${BRANCH_FORMAT}`],
    parseBranches,
    options,
  );
}

export function linkedWorktrees(
  cwd: string,
  options?: RunOptions,
): Promise<Query<Array<LinkedWorktree>>> {
  return query(
    cwd,
    ['worktree', 'list', '--porcelain'],
    parseWorktrees,
    options,
  );
}
