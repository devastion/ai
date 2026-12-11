import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  abortRebase,
  backupRef,
  commitStaged,
  conflictReport,
  continueRebase,
  land,
  landPlan,
  latestBackup,
  makeBackup,
  mergeFrom,
  rebaseOnto,
  rebasePlan,
  stagePaths,
  stagedStat,
  status,
  taskState,
  undoRebase,
  unstagePaths,
  applyPatchToIndex,
  nextStep,
  isClean,
} from '../src/index.ts';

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
      '-c',
      'rerere.enabled=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );
}

function write(cwd: string, file: string, content: string): void {
  writeFileSync(join(cwd, file), content);
}

function commit(file: string, content: string, cwd = root): void {
  write(cwd, file, content);
  git(cwd, 'add', '--', file);
  git(cwd, 'commit', '-qm', `set ${file}`);
}

beforeEach(() => {
  root = realpathSync(
    mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'git-write-')),
  );
  git(root, 'init', '-q', '-b', 'main');
  commit('a.txt', 'one\ntwo\nthree\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('staging', () => {
  it('stages and unstages paths without touching the working tree', async () => {
    write(root, 'a.txt', 'one\nTWO\nthree\n');
    expect(await stagePaths(root, ['a.txt'])).toEqual({ ok: true });
    const staged = await stagedStat(root);
    expect(staged.ok && staged.value.map((f) => f.path)).toEqual(['a.txt']);
    expect(await unstagePaths(root, ['a.txt'])).toEqual({ ok: true });
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('one\nTWO\nthree\n');
    const after = await status(root);
    expect(after.ok && after.value.unstaged.map((f) => f.path)).toEqual([
      'a.txt',
    ]);
  });

  it('unstages in a repository without commits', async () => {
    const fresh = realpathSync(mkdtempSync(join(tmpdir(), 'git-fresh-')));
    try {
      git(fresh, 'init', '-q', '-b', 'main');
      write(fresh, 'x.txt', 'x');
      await stagePaths(fresh, ['x.txt']);
      expect(await unstagePaths(fresh, ['x.txt'])).toEqual({ ok: true });
      const after = await status(fresh);
      expect(after.ok && after.value.untracked).toEqual(['x.txt']);
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it('applies a hunk patch to the index only', async () => {
    write(root, 'a.txt', 'ONE\ntwo\nthree\n');
    const diff = git(root, 'diff', '--', 'a.txt');
    expect(await applyPatchToIndex(root, diff)).toEqual({ ok: true });
    const staged = await stagedStat(root);
    expect(staged.ok && staged.value.length).toBe(1);
  });

  it('refuses a patch that does not apply', async () => {
    const outcome = await applyPatchToIndex(root, 'not a patch\n');
    expect(outcome.ok).toBe(false);
  });
});

describe('commit', () => {
  it('commits what is staged, with the message', async () => {
    write(root, 'b.txt', 'b');
    await stagePaths(root, ['b.txt']);
    expect(await commitStaged(root, 'Add b\n\nBody line\n')).toEqual({
      ok: true,
    });
    expect(git(root, 'log', '-1', '--format=%s%n%b').trim()).toBe(
      'Add b\nBody line',
    );
  });

  it('refuses when a hook rejects the commit', async () => {
    write(root, 'h.txt', 'h');
    await stagePaths(root, ['h.txt']);
    writeFileSync(
      join(root, '.git', 'hooks', 'pre-commit'),
      '#!/bin/sh\necho blocked >&2\nexit 1\n',
      { mode: 0o755 },
    );
    const outcome = await commitStaged(root, 'Blocked\n');
    expect(outcome.ok).toBe(false);
    rmSync(join(root, '.git', 'hooks', 'pre-commit'));
  });
});

describe('land', () => {
  it('fast-forwards a clean base checked out in the main checkout', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('t.txt', 't');
    git(root, 'checkout', '-q', 'main');
    git(root, 'checkout', '-q', 'task');
    git(root, 'checkout', '-q', 'main');
    const plan = await landPlan(root, 'task', 'main');
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.commits).toBe(1);
    expect(await land(root, plan)).toEqual({ ok: true });
    expect(git(root, 'rev-parse', 'main')).toBe(git(root, 'rev-parse', 'task'));
  });

  it('moves a base ref that no worktree has checked out', async () => {
    git(root, 'branch', 'task');
    git(root, 'checkout', '-q', 'task');
    commit('t.txt', 't', root);
    git(root, 'checkout', '-q', 'main');
    write(root, 'x.txt', 'elsewhere');
    git(root, 'checkout', '-q', 'task');
    const plan = await landPlan(root, 'task', 'main');
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.baseCheckout).toBeUndefined();
    git(root, 'checkout', '-q', 'main');
  });

  it('refuses when the base has commits the branch lacks', async () => {
    git(root, 'branch', 'task');
    commit('m.txt', 'm');
    const plan = await landPlan(root, 'task', 'main');
    expect(plan.ok).toBe(false);
  });

  it('refuses when the base checkout has uncommitted changes', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('t.txt', 't');
    git(root, 'checkout', '-q', 'main');
    write(root, 'a.txt', 'dirty');
    const plan = await landPlan(root, 'task', 'main');
    expect(plan.ok && (await land(root, plan))).toMatchObject({ ok: false });
    git(root, 'checkout', '--', 'a.txt');
  });
});

describe('merge from base', () => {
  it('reports conflicts and resolves them through the report', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('a.txt', 'one\ntask\nthree\n');
    git(root, 'checkout', '-q', 'main');
    commit('a.txt', 'one\nmain\nthree\n');
    git(root, 'checkout', '-q', 'task');
    const merged = await mergeFrom(root, 'main');
    expect(merged.ok).toBe(false);
    const report = await conflictReport(root);
    expect(report.operation).toBe('merge');
    expect(report.files).toEqual([
      expect.objectContaining({
        path: 'a.txt',
        kind: 'both-modified',
        hunks: 1,
      }),
    ]);
    expect(report.files[0]?.oursCommits.length).toBe(1);
    expect(report.files[0]?.theirsCommits.length).toBe(1);
    git(root, 'merge', '--abort');
  });
});

describe('rebase', () => {
  it('replays the branch and records how many commits were published', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('t.txt', 't');
    git(root, 'checkout', '-q', 'main');
    commit('m.txt', 'm');
    git(root, 'checkout', '-q', 'task');
    const plan = await rebasePlan(root, 'main');
    expect(plan).toEqual({ commits: 1, published: 0 });
    expect(await rebaseOnto(root, 'main', false)).toEqual({ ok: true });
    expect(git(root, 'log', '--format=%s', '-2').trim().split('\n')).toEqual([
      'set t.txt',
      'set m.txt',
    ]);
  });

  it('stops on conflict, then aborts', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('a.txt', 'task\n');
    git(root, 'checkout', '-q', 'main');
    commit('a.txt', 'main\n');
    git(root, 'checkout', '-q', 'task');
    const outcome = await rebaseOnto(root, 'main', false);
    expect(outcome.ok).toBe(false);
    expect((await conflictReport(root)).operation).toBe('rebase');
    expect(await abortRebase(root)).toEqual({ ok: true });
    expect(await isClean(root)).toBe(true);
  });

  it('continues after the conflict is resolved and staged', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('a.txt', 'task\n');
    git(root, 'checkout', '-q', 'main');
    commit('a.txt', 'main\n');
    git(root, 'checkout', '-q', 'task');
    await rebaseOnto(root, 'main', false);
    write(root, 'a.txt', 'resolved\n');
    await stagePaths(root, ['a.txt']);
    expect(await continueRebase(root)).toEqual({ ok: true });
    expect(git(root, 'show', 'HEAD:a.txt')).toBe('resolved\n');
  });

  it('makes a backup ref and undoes the rebase to it', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('t.txt', 't');
    const before = git(root, 'rev-parse', 'HEAD').trim();
    const ref = backupRef('app', 'task', new Date('2024-01-02T03:04:05Z'));
    expect(ref).toBe('refs/app/backup/task/2024-01-02T03-04-05Z');
    expect(await makeBackup(root, ref)).toEqual({ ok: true });
    commit('u.txt', 'u');
    const latest = await latestBackup(root, 'app', 'task');
    expect(latest).toBe(ref);
    expect(await undoRebase(root, latest ?? '')).toEqual({ ok: true });
    expect(git(root, 'rev-parse', 'HEAD').trim()).toBe(before);
  });

  it('counts commits already on a remote as published', async () => {
    const remote = realpathSync(mkdtempSync(join(tmpdir(), 'git-remote-')));
    try {
      git(remote, 'init', '-q', '--bare', '-b', 'main');
      git(root, 'remote', 'add', 'origin', remote);
      git(root, 'checkout', '-q', '-b', 'task');
      commit('p.txt', 'p');
      git(root, 'push', '-q', 'origin', 'task');
      commit('q.txt', 'q');
      const plan = await rebasePlan(root, 'main');
      expect(plan).toEqual({ commits: 2, published: 1 });
    } finally {
      rmSync(remote, { recursive: true, force: true });
    }
  });
});

describe('task state', () => {
  it('reports ahead, behind, cleanliness and the next step', async () => {
    git(root, 'checkout', '-q', '-b', 'task');
    commit('t.txt', 't');
    git(root, 'checkout', '-q', 'main');
    commit('m.txt', 'm');
    const state = await taskState(root, root, 'task', 'main');
    expect(state).toMatchObject({
      ahead: 1,
      behind: 1,
      clean: true,
      landed: false,
    });
    expect(nextStep(state, 'task')).toContain('git_rebase onto_base');
    git(root, 'checkout', '-q', 'task');
  });
});
