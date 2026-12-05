import { createHash } from 'node:crypto';
import { devNull } from 'node:os';

import type { Tone } from './colors.ts';

export type StatusV2 = {
  readonly branch: string;
  /** Diff base from `branch.oid`, or `(initial)` when the branch is unborn. */
  readonly headOid?: string;
  readonly staged: number;
  readonly modified: number;
  readonly untracked: number;
  readonly conflicts: number;
  readonly ahead: number;
  readonly behind: number;
  /** A repository without commits (`# branch.oid (initial)`). */
  readonly initial: boolean;
};

export type Numstat = { readonly added: number; readonly removed: number };

export type GitInfo = StatusV2 & Numstat & { readonly stashes: number };

const DETACHED = 'detached';
const CHANGE_FIELDS = 2;

type Counts = {
  readonly staged: number;
  readonly modified: number;
  readonly untracked: number;
  readonly conflicts: number;
};

const ZERO: Counts = { staged: 0, modified: 0, untracked: 0, conflicts: 0 };

function changeCounts(line: string): Counts {
  const [kind = '', xy = '..'] = line.split(' ', CHANGE_FIELDS);
  switch (kind) {
    case '?': {
      return { ...ZERO, untracked: 1 };
    }
    case 'u': {
      return { ...ZERO, conflicts: 1 };
    }
    case '1':
    case '2': {
      return {
        ...ZERO,
        staged: xy.startsWith('.') ? 0 : 1,
        modified: xy.length > 1 && !xy.endsWith('.') ? 1 : 0,
      };
    }
    default: {
      return ZERO;
    }
  }
}

function addCounts(a: Counts, b: Counts): Counts {
  return {
    staged: a.staged + b.staged,
    modified: a.modified + b.modified,
    untracked: a.untracked + b.untracked,
    conflicts: a.conflicts + b.conflicts,
  };
}

function header(lines: readonly string[], name: string): string | undefined {
  const prefix = `# ${name} `;
  return lines
    .find((line) => line.startsWith(prefix))
    ?.slice(prefix.length)
    .trim();
}

function branchName(head: string | undefined): string {
  return head === undefined || head === '' || head === '(detached)' ? DETACHED : head;
}

function aheadBehind(line: string | undefined): { ahead: number; behind: number } {
  const groups = /\+(?<ahead>\d+) -(?<behind>\d+)/u.exec(line ?? '')?.groups;
  return { ahead: Number(groups?.['ahead'] ?? 0), behind: Number(groups?.['behind'] ?? 0) };
}

/** Parses `git status --porcelain=v2 --branch`. Ignored (`!`) entries are not counted. */
export function parseStatusV2(output: string): StatusV2 {
  const lines = output.split('\n');
  const headOid = header(lines, 'branch.oid');
  return {
    ...lines.map((line) => changeCounts(line)).reduce((a, b) => addCounts(a, b), ZERO),
    ...aheadBehind(header(lines, 'branch.ab')),
    branch: branchName(header(lines, 'branch.head')),
    ...(headOid === undefined || headOid === '' ? {} : { headOid }),
    initial: headOid === '(initial)',
  };
}

function lineCount(text: string | undefined): number {
  const value = Number(text);
  return Number.isInteger(value) ? value : 0;
}

/** Sums `git diff --numstat`. Binary files (`-`) count as 0. */
export function parseNumstat(output: string): Numstat {
  return output.split('\n').reduce<Numstat>(
    (sum, line) => {
      const columns = line.split('\t');
      return {
        added: sum.added + lineCount(columns[0]),
        removed: sum.removed + lineCount(columns[1]),
      };
    },
    { added: 0, removed: 0 },
  );
}

/** Counts the lines of `git stash list`. */
export function parseStashCount(output: string): number {
  return output.split('\n').filter((line) => line.trim() !== '').length;
}

/** Default colour, `error` when conflicted or diverged. */
export function branchTone(
  info: Pick<StatusV2, 'conflicts' | 'ahead' | 'behind'>,
): Tone | undefined {
  return info.conflicts > 0 || (info.ahead > 0 && info.behind > 0) ? 'error' : undefined;
}

export type Badge = { readonly text: string; readonly tone: Tone };

/** Non-zero badges in the order `+ ! ? = * ⇡ ⇣`; empty when all are zero. */
export function badges(info: GitInfo): Badge[] {
  const all: Array<readonly [string, number, Tone]> = [
    ['+', info.staged, 'dim'],
    ['!', info.modified, 'dim'],
    ['?', info.untracked, 'dim'],
    ['=', info.conflicts, 'error'],
    ['*', info.stashes, 'dim'],
    ['⇡', info.ahead, 'dim'],
    ['⇣', info.behind, 'dim'],
  ];
  return all
    .filter(([, count]) => count > 0)
    .map(([symbol, count, tone]) => ({ text: `${symbol}${String(count)}`, tone }));
}

export type ExecResultLike = {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
};
export type ExecFn = (
  command: string,
  args: readonly string[],
  options: Readonly<{ cwd: string; timeout: number }>,
) => Promise<ExecResultLike>;

export type GitOutcome =
  | { readonly kind: 'ok'; readonly info: GitInfo }
  | { readonly kind: 'not-repo' }
  | { readonly kind: 'failed' };

export const GIT_TIMEOUT_MS = 2000;
export function isNotRepo(result: ExecResultLike | undefined): boolean {
  return (
    result !== undefined &&
    result.code !== 0 &&
    result.stderr.toLowerCase().includes('not a git repository')
  );
}

async function git(
  exec: ExecFn,
  cwd: string,
  args: readonly string[],
): Promise<ExecResultLike | undefined> {
  try {
    const result = await exec('git', ['--no-optional-locks', ...args], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
    });
    return result;
  } catch {
    // A spawn failure (no git binary) is treated like a failed run: keep the previous values.
    return undefined;
  }
}

const ZERO_DIFF: Numstat = { added: 0, removed: 0 };

function cachedDiff(status: StatusV2, previous: GitInfo | undefined): Numstat {
  // A different branch or base commit makes the previous diff misleading, including detached HEAD.
  if (
    previous?.branch !== status.branch ||
    status.headOid === undefined ||
    previous.headOid !== status.headOid
  ) {
    return ZERO_DIFF;
  }
  return { added: previous.added, removed: previous.removed };
}

async function emptyTree(exec: ExecFn, cwd: string): Promise<string | undefined> {
  const format = await git(exec, cwd, ['rev-parse', '--show-object-format']);
  const algorithm = format?.code === 0 ? format.stdout.trim() : undefined;
  if (algorithm === 'sha1' || algorithm === 'sha256') {
    // Git recognizes the empty tree without needing to write an object.
    return createHash(algorithm).update('tree 0\0').digest('hex');
  }
  // Older Git may echo the unsupported option. Let Git hash an empty tree in its own object format.
  const hashed = await git(exec, cwd, ['hash-object', '-t', 'tree', '--no-filters', '--', devNull]);
  const oid = hashed?.code === 0 ? hashed.stdout.trim() : '';
  return /^(?:[\da-f]{40}|[\da-f]{64})$/u.test(oid) ? oid : undefined;
}

async function diffCounts(
  exec: ExecFn,
  cwd: string,
  status: StatusV2,
  previous: GitInfo | undefined,
): Promise<Numstat> {
  // Use an explicit base: even an unborn branch can gain a HEAD between status and diff.
  const base = status.initial ? await emptyTree(exec, cwd) : status.headOid;
  if (base === undefined) {
    return cachedDiff(status, previous);
  }
  const options = status.initial ? ['--cached'] : [];
  const result = await git(exec, cwd, ['diff', '--numstat', ...options, base, '--']);
  return result?.code === 0 ? parseNumstat(result.stdout) : cachedDiff(status, previous);
}

/** Runs status and stash in parallel, then diffs against the status base. Prior values must be from the same working tree. */
export async function runGitRefresh(
  exec: ExecFn,
  cwd: string,
  previous?: GitInfo,
): Promise<GitOutcome> {
  const statusResult = git(exec, cwd, ['status', '--porcelain=v2', '--branch']);
  const stashResult = git(exec, cwd, ['stash', 'list']);
  const status = await statusResult;
  if (status?.code !== 0) {
    await stashResult;
    return { kind: isNotRepo(status) ? 'not-repo' : 'failed' };
  }
  const parsed = parseStatusV2(status.stdout);
  const [counts, stash] = await Promise.all([diffCounts(exec, cwd, parsed, previous), stashResult]);
  return {
    kind: 'ok',
    info: {
      ...parsed,
      ...counts,
      stashes: stash?.code === 0 ? parseStashCount(stash.stdout) : (previous?.stashes ?? 0),
    },
  };
}
