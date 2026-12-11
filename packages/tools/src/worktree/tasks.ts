import { existsSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { runCommand } from '../exec.ts';

const GIT_TIMEOUT_MS = 60_000;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const IN_PROGRESS = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply'];

export interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

export async function git(
  cwd: string,
  args: ReadonlyArray<string>,
  signal?: AbortSignal,
): Promise<GitResult> {
  const run = await runCommand(['git', ...args], cwd, GIT_TIMEOUT_MS, signal);
  return {
    ok: run.status === 'exit' && run.exitCode === 0,
    stdout: run.stdout,
    stderr: (run.stderr.trim() || run.note) ?? '',
  };
}

export type Refusal = { ok: false; reason: string };

export interface Layout {
  ok: true;
  root: string;
  base: string;
}

export interface CreatePlan {
  ok: true;
  root: string;
  path: string;
  branch: string;
}

export interface TaskWorktree {
  slug: string;
  path: string;
  branch: string | undefined;
  missing: boolean;
}

export interface RemovalRisk {
  dirty: boolean;
  unmerged: number | undefined;
}

export function slugProblem(slug: string): string | undefined {
  if (!SLUG.test(slug) || slug.includes('..') || slug.endsWith('.lock')) {
    return `"${slug}" is not a valid slug: use letters, digits, ".", "_" and "-", start with a letter or digit, and do not use ".." or end with ".lock"`;
  }
  return undefined;
}

export async function layout(
  cwd: string,
  dir: string,
): Promise<Layout | Refusal> {
  const common = await git(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--git-common-dir',
  ]);
  const commonDir = common.stdout.trim();
  if (!common.ok || basename(commonDir) !== '.git') {
    return {
      ok: false,
      reason: 'not inside a git checkout with a .git directory',
    };
  }
  const root = dirname(commonDir);
  const base = resolve(root, dir);
  const inside = relative(root, base);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    return {
      ok: false,
      reason: `the worktree directory "${dir}" must be inside the main checkout ${root}`,
    };
  }
  return { ok: true, root, base };
}

async function inProgress(cwd: string): Promise<string | undefined> {
  for (const name of IN_PROGRESS) {
    const path = await git(cwd, [
      'rev-parse',
      '--path-format=absolute',
      '--git-path',
      name,
    ]);
    if (path.ok && existsSync(path.stdout.trim())) {
      return name === 'MERGE_HEAD' ? 'a merge' : 'a rebase';
    }
  }
  return undefined;
}

export async function planCreate(
  cwd: string,
  options: { dir: string; branchPrefix: string },
  slug: string,
): Promise<CreatePlan | Refusal> {
  const problem = slugProblem(slug);
  if (problem !== undefined) {
    return { ok: false, reason: problem };
  }
  const branch = `${options.branchPrefix}${slug}`;
  const format = await git(cwd, ['check-ref-format', '--branch', branch]);
  if (!format.ok) {
    return { ok: false, reason: `"${branch}" is not a valid branch name` };
  }
  const where = await layout(cwd, options.dir);
  if (!where.ok) {
    return where;
  }
  const path = join(where.base, slug);
  const operation = await inProgress(cwd);
  if (operation !== undefined) {
    return {
      ok: false,
      reason: `${operation} is in progress in ${cwd}; finish or abort it first`,
    };
  }
  if (existsSync(path)) {
    return { ok: false, reason: `${path} already exists` };
  }
  const exists = await git(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ]);
  if (exists.ok) {
    return { ok: false, reason: `branch ${branch} already exists` };
  }
  const ignored = await git(where.root, [
    'check-ignore',
    '--quiet',
    relative(where.root, path),
  ]);
  if (!ignored.ok) {
    const entry = relative(where.root, where.base);
    return {
      ok: false,
      reason: `${entry}/ is not git-ignored, so the worktree would show up as untracked files; add "/${entry}/" to .gitignore or .git/info/exclude first`,
    };
  }
  return { ok: true, root: where.root, path, branch };
}

export async function createWorktree(
  cwd: string,
  plan: CreatePlan,
  signal?: AbortSignal,
): Promise<GitResult> {
  return git(
    cwd,
    ['worktree', 'add', '-b', plan.branch, plan.path, 'HEAD'],
    signal,
  );
}

export function parseWorktreeList(
  porcelain: string,
  base: string,
): Array<TaskWorktree> {
  const tasks: Array<TaskWorktree> = [];
  for (const block of porcelain.split('\n\n')) {
    const lines = block.split('\n');
    const path = lines
      .find((line) => line.startsWith('worktree '))
      ?.slice('worktree '.length);
    if (path === undefined || dirname(path) !== base) {
      continue;
    }
    const ref = lines
      .find((line) => line.startsWith('branch '))
      ?.slice('branch '.length);
    tasks.push({
      slug: basename(path),
      path,
      branch: ref?.replace(/^refs\/heads\//, ''),
      missing:
        lines.some((line) => line.startsWith('prunable')) || !existsSync(path),
    });
  }
  return tasks;
}

export async function listTasks(
  cwd: string,
  dir: string,
): Promise<Array<TaskWorktree> | Refusal> {
  const where = await layout(cwd, dir);
  if (!where.ok) {
    return where;
  }
  const list = await git(cwd, ['worktree', 'list', '--porcelain']);
  if (!list.ok) {
    return { ok: false, reason: `git worktree list failed: ${list.stderr}` };
  }
  return parseWorktreeList(list.stdout, where.base);
}

export function isRisky(risk: RemovalRisk): boolean {
  return risk.dirty || risk.unmerged !== 0;
}

export async function removalRisk(
  cwd: string,
  task: TaskWorktree,
): Promise<RemovalRisk> {
  const status = task.missing
    ? undefined
    : await git(task.path, ['status', '--porcelain']);
  const dirty =
    status !== undefined && (!status.ok || status.stdout.trim() !== '');
  if (task.branch === undefined) {
    return { dirty, unmerged: 0 };
  }
  const ref = `refs/heads/${task.branch}`;
  const unmerged = await git(cwd, [
    'rev-list',
    '--count',
    ref,
    '--not',
    `--exclude=${task.branch}`,
    '--branches',
    '--remotes',
  ]);
  return {
    dirty,
    unmerged: unmerged.ok ? Number(unmerged.stdout.trim()) : undefined,
  };
}

export async function removeWorktree(
  cwd: string,
  task: TaskWorktree,
  force: boolean,
): Promise<GitResult> {
  if (task.missing) {
    return git(cwd, ['worktree', 'prune']);
  }
  return git(cwd, [
    'worktree',
    'remove',
    ...(force ? ['--force'] : []),
    task.path,
  ]);
}
