import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Exec = ExtensionAPI['exec'];

export type GitResult = { readonly stdout: string; readonly stderr: string; readonly code: number };

export type ListedWorktree = {
  readonly path: string;
  readonly head: string;
  /** Short branch name; `undefined` when detached or bare. */
  readonly branch: string | undefined;
};

const GIT_TIMEOUT_MS = 30_000;
const HEADS = 'refs/heads/';

/** Runs git; never throws on a non-zero exit. */
export async function git(exec: Exec, cwd: string, args: readonly string[]): Promise<GitResult> {
  const result = await exec('git', [...args], { cwd, timeout: GIT_TIMEOUT_MS });
  return { stdout: result.stdout, stderr: result.stderr, code: result.code };
}

/** Runs git and throws with its message on a non-zero exit. Returns trimmed stdout. */
export async function gitOrThrow(
  exec: Exec,
  cwd: string,
  args: readonly string[],
): Promise<string> {
  const result = await git(exec, cwd, args);
  if (result.code !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
  return result.stdout.trim();
}

/** Parses `git worktree list --porcelain`. The first entry is the main checkout. */
export function parseWorktreeList(porcelain: string): ListedWorktree[] {
  const entries: ListedWorktree[] = [];
  for (const block of porcelain.split(/\n\s*\n/u)) {
    let path: string | undefined;
    let head = '';
    let branch: string | undefined;
    for (const line of block.split('\n')) {
      if (line.startsWith('worktree ')) {
        path = line.slice('worktree '.length);
      } else if (line.startsWith('HEAD ')) {
        head = line.slice('HEAD '.length);
      } else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length);
        branch = ref.startsWith(HEADS) ? ref.slice(HEADS.length) : ref;
      }
    }
    if (path !== undefined) {
      entries.push({ path, head, branch });
    }
  }
  return entries;
}

/** Parses `git rev-list --left-right --count <base>...<branch>`: left is behind, right is ahead. */
export function parseAheadBehind(output: string): { ahead: number; behind: number } | undefined {
  const match = /^(?<behind>\d+)\s+(?<ahead>\d+)$/u.exec(output.trim());
  const { behind, ahead } = match?.groups ?? {};
  return behind === undefined || ahead === undefined
    ? undefined
    : { behind: Number(behind), ahead: Number(ahead) };
}

/** Every worktree of the repo that contains `cwd`; the first is the main checkout. */
export async function listWorktrees(exec: Exec, cwd: string): Promise<ListedWorktree[]> {
  return parseWorktreeList(await gitOrThrow(exec, cwd, ['worktree', 'list', '--porcelain']));
}

/** The repo's top-level directory for `cwd`, or `undefined` outside a git repository. */
export async function toplevel(exec: Exec, cwd: string): Promise<string | undefined> {
  const result = await git(exec, cwd, ['rev-parse', '--show-toplevel']);
  return result.code === 0 ? result.stdout.trim() : undefined;
}

/** The checked-out branch, or `''` when detached. */
// oxlint-disable-next-line eslint/require-await -- returns the promise unchanged
export async function currentBranch(exec: Exec, cwd: string): Promise<string> {
  return gitOrThrow(exec, cwd, ['branch', '--show-current']);
}

export async function isDirty(exec: Exec, cwd: string): Promise<boolean> {
  return (await gitOrThrow(exec, cwd, ['status', '--porcelain'])) !== '';
}

export async function branchExists(exec: Exec, cwd: string, branch: string): Promise<boolean> {
  const result = await git(exec, cwd, ['rev-parse', '--verify', '--quiet', `${HEADS}${branch}`]);
  return result.code === 0;
}

export async function aheadBehind(
  exec: Exec,
  cwd: string,
  base: string,
  branch: string,
): Promise<{ ahead: number; behind: number } | undefined> {
  const result = await git(exec, cwd, [
    'rev-list',
    '--left-right',
    '--count',
    `${base}...${branch}`,
  ]);
  return result.code === 0 ? parseAheadBehind(result.stdout) : undefined;
}

function baseKey(branch: string): string {
  return `branch.${branch}.worktreeBase`;
}

/** Remembers the base in the repo's git config, so `/worktree done` works from any session. */
export async function recordBase(
  exec: Exec,
  cwd: string,
  branch: string,
  base: string,
): Promise<void> {
  await gitOrThrow(exec, cwd, ['config', baseKey(branch), base]);
}

export async function recordedBase(
  exec: Exec,
  cwd: string,
  branch: string,
): Promise<string | undefined> {
  const result = await git(exec, cwd, ['config', '--get', baseKey(branch)]);
  const value = result.stdout.trim();
  return result.code === 0 && value !== '' ? value : undefined;
}
