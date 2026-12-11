import { existsSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { operation } from './state.ts';
import { runGit } from './run.ts';
import type { GitRun, RunOptions } from './run.ts';
import { parseWorktrees } from './parse/worktrees.ts';

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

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
  start: string;
  base: string | undefined;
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
  options: RunOptions = {},
): Promise<Layout | Refusal> {
  const common = await runGit(
    cwd,
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    options,
  );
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

export async function planCreate(
  cwd: string,
  options: { dir: string; branchPrefix: string },
  slug: string,
  base?: string,
): Promise<CreatePlan | Refusal> {
  const problem = slugProblem(slug);
  if (problem !== undefined) {
    return { ok: false, reason: problem };
  }
  const branch = `${options.branchPrefix}${slug}`;
  const format = await runGit(cwd, ['check-ref-format', '--branch', branch]);
  if (!format.ok) {
    return { ok: false, reason: `"${branch}" is not a valid branch name` };
  }
  const where = await layout(cwd, options.dir);
  if (!where.ok) {
    return where;
  }
  const path = join(where.base, slug);
  const busy = await operation(cwd);
  if (busy !== undefined) {
    return {
      ok: false,
      reason: `a ${busy} is in progress in ${cwd}; finish or abort it first`,
    };
  }
  if (existsSync(path)) {
    return { ok: false, reason: `${path} already exists` };
  }
  const exists = await runGit(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    `refs/heads/${branch}`,
  ]);
  if (exists.ok) {
    return { ok: false, reason: `branch ${branch} already exists` };
  }
  const ignored = await runGit(where.root, [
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
  const start = base ?? 'HEAD';
  const startOk = await runGit(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    `${start}^{commit}`,
  ]);
  if (!startOk.ok) {
    return { ok: false, reason: `"${start}" is not a commit` };
  }
  const current = await runGit(cwd, [
    'symbolic-ref',
    '--quiet',
    '--short',
    'HEAD',
  ]);
  const branchOf = base ?? (current.ok ? current.stdout.trim() : undefined);
  return { ok: true, root: where.root, path, branch, start, base: branchOf };
}

export function createWorktree(
  cwd: string,
  plan: CreatePlan,
  signal?: AbortSignal,
): Promise<GitRun> {
  return runGit(
    cwd,
    ['worktree', 'add', '-b', plan.branch, plan.path, plan.start],
    { signal },
  );
}

export async function recordBase(
  cwd: string,
  plan: CreatePlan,
  signal?: AbortSignal,
): Promise<GitRun> {
  if (plan.base === undefined) {
    return { ok: true, missing: false, stdout: '', stderr: '' };
  }
  return runGit(cwd, ['config', `branch.${plan.branch}.taskBase`, plan.base], {
    signal,
  });
}

export async function taskBase(
  cwd: string,
  branch: string,
): Promise<string | undefined> {
  const run = await runGit(cwd, [
    'config',
    '--get',
    `branch.${branch}.taskBase`,
  ]);
  return run.ok ? run.stdout.trim() : undefined;
}

export function parseWorktreeList(
  porcelain: string,
  base: string,
): Array<TaskWorktree> {
  return parseWorktrees(porcelain)
    .filter((worktree) => dirname(worktree.path) === base)
    .map((worktree) => ({
      slug: basename(worktree.path),
      path: worktree.path,
      branch: worktree.branch,
      missing: worktree.prunable || !existsSync(worktree.path),
    }));
}

export async function listTasks(
  cwd: string,
  dir: string,
  options: RunOptions = {},
): Promise<Array<TaskWorktree> | Refusal> {
  const where = await layout(cwd, dir, options);
  if (!where.ok) {
    return where;
  }
  const list = await runGit(cwd, ['worktree', 'list', '--porcelain'], options);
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
    : await runGit(task.path, ['status', '--porcelain']);
  const dirty =
    status !== undefined && (!status.ok || status.stdout.trim() !== '');
  if (task.branch === undefined) {
    return { dirty, unmerged: 0 };
  }
  const ref = `refs/heads/${task.branch}`;
  const unmerged = await runGit(cwd, [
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

export function removeWorktree(
  cwd: string,
  task: TaskWorktree,
  force: boolean,
): Promise<GitRun> {
  if (task.missing) {
    return runGit(cwd, ['worktree', 'prune']);
  }
  return runGit(cwd, [
    'worktree',
    'remove',
    ...(force ? ['--force'] : []),
    task.path,
  ]);
}
