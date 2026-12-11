import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  RepoCache,
  blame,
  branches,
  diffPatch,
  diffStat,
  linkedWorktrees,
  log,
  operation,
  repoInfo,
  show,
  status,
} from '../src/index.ts';
import { parseStatus } from '../src/parse/status.ts';
import { parseNumstat } from '../src/parse/numstat.ts';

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

function write(file: string, content: string): void {
  writeFileSync(join(root, file), content);
}

function commit(file: string, content = file): void {
  write(file, content);
  git(root, 'add', '--', file);
  git(root, 'commit', '-qm', `add ${file}`);
}

beforeEach(() => {
  root = realpathSync(
    mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'git-read-')),
  );
  git(root, 'init', '-q', '-b', 'main');
  commit('a.txt', 'one\ntwo\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('repoInfo', () => {
  it('finds the top level of the main checkout', async () => {
    expect(await repoInfo(root)).toMatchObject({
      ok: true,
      toplevel: root,
      linked: false,
    });
  });

  it('refuses outside a repository', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'git-none-'));
    try {
      expect(await repoInfo(outside)).toMatchObject({ ok: false });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('status', () => {
  it('splits staged, unstaged, untracked and renamed entries', async () => {
    write('a.txt', 'changed\n');
    write('new.txt', 'x');
    git(root, 'mv', 'a.txt', 'b.txt');
    write('c.txt', 'staged');
    git(root, 'add', 'c.txt');
    const result = await status(root);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const { value } = result;
    expect(value.branch).toBe('main');
    expect(value.untracked).toEqual(['new.txt']);
    expect(value.staged.map((e) => [e.path, e.kind])).toEqual([
      ['b.txt', 'renamed'],
      ['c.txt', 'added'],
    ]);
    expect(value.staged[0]?.origPath).toBe('a.txt');
    expect(value.unstaged).toEqual([
      { path: 'b.txt', kind: 'modified', origPath: 'a.txt' },
    ]);
  });

  it('reports detached HEAD, upstream and ahead/behind', () => {
    const parsed = parseStatus(
      [
        '# branch.oid 1234',
        '# branch.head (detached)',
        '# branch.upstream origin/main',
        '# branch.ab +2 -3',
        '',
      ].join('\0'),
    );
    expect(parsed).toMatchObject({
      head: '1234',
      branch: undefined,
      upstream: 'origin/main',
      ahead: 2,
      behind: 3,
    });
  });

  it('keeps paths with spaces and reports unmerged entries', () => {
    const parsed = parseStatus(
      [
        '1 .M N... 100644 100644 100644 a b my file.txt',
        'u UU N... 100644 100644 100644 100644 a b c conflict here.txt',
        '',
      ].join('\0'),
    );
    expect(parsed.unstaged).toEqual([
      { path: 'my file.txt', kind: 'modified' },
    ]);
    expect(parsed.conflicted).toEqual(['conflict here.txt']);
  });
});

describe('operation', () => {
  it('names a merge in progress and none when clean', async () => {
    expect(await operation(root)).toBeUndefined();
    git(root, 'checkout', '-q', '-b', 'other');
    commit('a.txt', 'theirs\n');
    git(root, 'checkout', '-q', 'main');
    commit('a.txt', 'ours\n');
    try {
      git(root, 'merge', '--no-edit', 'other');
    } catch {
      // the conflict is the point of this test
    }
    expect(await operation(root)).toBe('merge');
  });
});

describe('log and show', () => {
  it('lists commits newest first with subjects and parents', async () => {
    commit('b.txt');
    const result = await log(root, { limit: 10 });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) {
      return;
    }
    expect(result.value.map((c) => c.subject)).toEqual([
      'add b.txt',
      'add a.txt',
    ]);
    expect(result.value[0]?.parents).toEqual([result.value[1]?.hash]);
    expect(result.value[1]?.parents).toEqual([]);
  });

  it('shows one commit with its file stats', async () => {
    write('a.txt', 'one\nthree\n');
    git(root, 'commit', '-qam', 'edit');
    const result = await show(root, 'HEAD');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.commit.subject).toBe('edit');
    expect(result.value.files).toEqual([
      { path: 'a.txt', added: 1, deleted: 1 },
    ]);
  });
});

describe('diff', () => {
  it('reports working tree and staged stats and a patch', async () => {
    write('a.txt', 'one\nthree\n');
    const unstaged = await diffStat(root, { staged: false });
    expect(unstaged).toEqual({
      ok: true,
      value: [{ path: 'a.txt', added: 1, deleted: 1 }],
    });
    git(root, 'add', 'a.txt');
    const staged = await diffStat(root, { staged: true });
    expect(staged.ok && staged.value.length).toBe(1);
    const patch = await diffPatch(root, { staged: true });
    expect(patch.ok && patch.value).toContain('+three');
  });

  it('parses rename records with two paths', () => {
    expect(parseNumstat('1\t0\t\0old.txt\0new.txt\0')).toEqual([
      { path: 'new.txt', added: 1, deleted: 0 },
    ]);
    expect(parseNumstat('-\t-\tbin.png\0')).toEqual([
      { path: 'bin.png', added: undefined, deleted: undefined },
    ]);
  });
});

describe('blame', () => {
  it('attributes each line to its commit', async () => {
    commit('a.txt', 'one\nsecond\n');
    const result = await blame(root, { path: 'a.txt' });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.value.map((l) => [l.line, l.content, l.summary])).toEqual([
      [1, 'one', 'add a.txt'],
      [2, 'second', 'add a.txt'],
    ]);
    expect(result.value[0]?.author).toBe('t');
  });
});

describe('branches and worktrees', () => {
  it('lists branches with the worktree each is checked out in', async () => {
    git(root, 'branch', 'feature');
    const worktreePath = join(
      root,
      '..',
      `wt-${Math.random().toString(36).slice(2)}`,
    );
    git(root, 'worktree', 'add', '-q', worktreePath, 'feature');
    try {
      const list = await branches(root);
      expect(list.ok).toBe(true);
      if (!list.ok) {
        return;
      }
      const feature = list.value.find((b) => b.name === 'feature');
      expect(feature?.worktree).toBe(realpathSync(worktreePath));
      expect(list.value.find((b) => b.name === 'main')?.current).toBe(true);
      const worktrees = await linkedWorktrees(root);
      expect(worktrees.ok && worktrees.value.map((w) => w.branch)).toEqual(
        expect.arrayContaining(['main', 'feature']),
      );
    } finally {
      rmSync(worktreePath, { recursive: true, force: true });
    }
  });
});

describe('RepoCache', () => {
  it('serves the same status until the index or refs change', async () => {
    const cache = new RepoCache();
    const first = await cache.status(root);
    const again = await cache.status(root);
    expect(again).toBe(first);
    write('a.txt', 'dirty\n');
    git(root, 'add', 'a.txt');
    const after = await cache.status(root);
    expect(after).not.toBe(first);
    expect(after?.status.ok && after.status.value.staged.length).toBe(1);
  });

  it('drops entries on invalidate', async () => {
    const cache = new RepoCache();
    const first = await cache.status(root);
    cache.invalidate(root);
    expect(await cache.status(root)).not.toBe(first);
  });
});
