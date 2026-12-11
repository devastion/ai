import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  createWorktree,
  isRisky,
  listTasks,
  planCreate,
  removalRisk,
  slugProblem,
} from '../src/worktree/tasks.ts';
import type { CreatePlan, TaskWorktree } from '../src/worktree/tasks.ts';

const OPTIONS = { dir: '.worktrees', branchPrefix: '' };

let root = '';

function git(cwd: string, ...args: Array<string>): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
}

function commit(cwd: string, file: string): void {
  writeFileSync(join(cwd, file), file);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-qm', file);
}

async function created(slug: string): Promise<TaskWorktree> {
  const plan = await planCreate(root, OPTIONS, slug);
  expect(plan.ok).toBe(true);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- narrowed by the assertion above
  expect((await createWorktree(root, plan as CreatePlan)).ok).toBe(true);
  const tasks = await listTasks(root, OPTIONS.dir);
  const task = Array.isArray(tasks)
    ? tasks.find((t) => t.slug === slug)
    : undefined;
  expect(task).toBeDefined();
  return task!;
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'wt-')));
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, '.gitignore'), '/.worktrees/\n');
  git(root, 'add', '.gitignore');
  git(root, 'commit', '-qm', 'init');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('slugs', () => {
  it('accepts simple names and refuses paths, dots and refs', () => {
    expect(slugProblem('settle-check_2.x')).toBeUndefined();
    for (const bad of ['', '-x', 'a/b', '../x', 'a..b', 'x.lock', 'a b']) {
      expect(slugProblem(bad)).toBeDefined();
    }
  });
});

describe('create', () => {
  it('refuses when the worktree directory is not git-ignored', async () => {
    writeFileSync(join(root, '.gitignore'), '');
    const plan = await planCreate(root, OPTIONS, 'task');
    expect(plan).toMatchObject({ ok: false });
    expect(!plan.ok && plan.reason).toContain('not git-ignored');
  });

  it('refuses a directory outside the main checkout', async () => {
    const plan = await planCreate(root, { ...OPTIONS, dir: '../out' }, 'task');
    expect(!plan.ok && plan.reason).toContain('inside the main checkout');
  });

  it('refuses an existing branch or directory', async () => {
    git(root, 'branch', 'taken');
    expect(await planCreate(root, OPTIONS, 'taken')).toMatchObject({
      ok: false,
      reason: 'branch taken already exists',
    });
    mkdirSync(join(root, '.worktrees', 'there'), { recursive: true });
    const plan = await planCreate(root, OPTIONS, 'there');
    expect(!plan.ok && plan.reason).toContain('already exists');
  });

  it('resolves the directory against the main checkout from a linked worktree', async () => {
    const task = await created('first');
    const plan = await planCreate(task.path, OPTIONS, 'second');
    expect(plan).toMatchObject({
      ok: true,
      path: join(root, '.worktrees', 'second'),
      branch: 'second',
    });
  });
});

describe('removal risk', () => {
  it('is safe for a clean worktree whose commits are on another branch', async () => {
    const task = await created('clean');
    expect(await removalRisk(root, task)).toEqual({
      dirty: false,
      unmerged: 0,
    });
  });

  it('is risky with uncommitted changes', async () => {
    const task = await created('dirty');
    writeFileSync(join(task.path, 'new.txt'), 'x');
    const risk = await removalRisk(root, task);
    expect(risk.dirty).toBe(true);
    expect(isRisky(risk)).toBe(true);
  });

  it('is risky with commits on no other branch or remote', async () => {
    const task = await created('ahead');
    commit(task.path, 'work.txt');
    const risk = await removalRisk(root, task);
    expect(risk).toEqual({ dirty: false, unmerged: 1 });
    expect(isRisky(risk)).toBe(true);
  });
});
