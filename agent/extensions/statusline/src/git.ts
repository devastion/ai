import type { Tone } from './colors.ts';

export type StatusV2 = {
  readonly branch: string;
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
  return {
    ...lines.map((line) => changeCounts(line)).reduce((a, b) => addCounts(a, b), ZERO),
    ...aheadBehind(header(lines, 'branch.ab')),
    branch: branchName(header(lines, 'branch.head')),
    initial: header(lines, 'branch.oid')?.includes('(initial)') === true,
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
const NOT_A_REPO = 'not a git repository';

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

/** Runs the three git commands in parallel. Never throws. */
export async function runGitRefresh(exec: ExecFn, cwd: string): Promise<GitOutcome> {
  const [status, stash, diff] = await Promise.all([
    git(exec, cwd, ['status', '--porcelain=v2', '--branch']),
    git(exec, cwd, ['stash', 'list']),
    git(exec, cwd, ['diff', 'HEAD', '--numstat']),
  ]);
  if (status?.code !== 0) {
    return status?.stderr.toLowerCase().includes(NOT_A_REPO) === true
      ? { kind: 'not-repo' }
      : { kind: 'failed' };
  }
  const parsed = parseStatusV2(status.stdout);
  // `git diff HEAD` fails in a repository without commits; compare the index instead.
  const numstat = parsed.initial ? await git(exec, cwd, ['diff', '--cached', '--numstat']) : diff;
  if (stash?.code !== 0 || numstat?.code !== 0) {
    return { kind: 'failed' };
  }
  return {
    kind: 'ok',
    info: { ...parsed, ...parseNumstat(numstat.stdout), stashes: parseStashCount(stash.stdout) },
  };
}
