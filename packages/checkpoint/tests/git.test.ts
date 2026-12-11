import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { prune, restore, snapshot, workTree } from '../src/git.ts';

const PREFIX = 'refs/test/checkpoints';
const DAY_MS = 24 * 60 * 60 * 1000;

let root: string;

function git(args: ReadonlyArray<string>, cwd: string = root): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

function write(path: string, content: string): void {
  const file = join(root, path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

function read(path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

function filesOf(commit: string): Array<string> {
  return git(['ls-tree', '-r', '--name-only', commit]).trim().split('\n');
}

beforeEach(() => {
  root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'checkpoint-git-'));
  git(['init', '-q']);
  write('.gitignore', 'ignored.txt\nnode_modules/\n');
  write('a.txt', 'old');
  write('c.txt', 'gone soon');
  write('d', 'a file');
  git(['add', '.']);
  git(['commit', '-q', '-m', 'initial']);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('snapshot', () => {
  it('captures untracked files and skips ignored ones', async () => {
    write('new.txt', 'fresh');
    write('ignored.txt', 'local secret');
    const sha = await snapshot(root, PREFIX);
    const files = filesOf(sha);
    expect(files).toContain('new.txt');
    expect(files).not.toContain('ignored.txt');
  });

  it('leaves the index and stash list alone', async () => {
    write('a.txt', 'staged');
    git(['add', 'a.txt']);
    write('a.txt', 'unstaged');
    await snapshot(root, PREFIX);
    expect(git(['diff', '--cached', '--name-only']).trim()).toBe('a.txt');
    expect(git(['stash', 'list']).trim()).toBe('');
  });

  it('works before the first commit', async () => {
    const fresh = mkdtempSync(
      join(process.env.TMPDIR ?? '/tmp', 'checkpoint-empty-'),
    );
    try {
      git(['init', '-q'], fresh);
      writeFileSync(join(fresh, 'a.txt'), 'first');
      const sha = await snapshot(fresh, PREFIX);
      expect(sha).toMatch(/^[0-9a-f]{40}$/);
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it('reuses the previous commit when nothing changed', async () => {
    write('new.txt', 'fresh');
    const first = await snapshot(root, PREFIX);
    const second = await snapshot(root, PREFIX, first);
    expect(second).toBe(first);
  });

  it('restores changed, added and removed files', async () => {
    write('ignored.txt', 'v1');
    const before = await snapshot(root, PREFIX);
    write('a.txt', 'edited');
    write('b.txt', 'added');
    rmSync(join(root, 'c.txt'));
    rmSync(join(root, 'd'));
    write('d/x', 'now a directory');
    write('ignored.txt', 'v2');

    const undo = await restore(root, before, PREFIX);

    expect(read('a.txt')).toBe('old');
    expect(existsSync(join(root, 'b.txt'))).toBe(false);
    expect(read('c.txt')).toBe('gone soon');
    expect(readFileSync(join(root, 'd'), 'utf8')).toBe('a file');
    expect(read('ignored.txt')).toBe('v2');

    await restore(root, undo, PREFIX);
    expect(read('a.txt')).toBe('edited');
    expect(read('b.txt')).toBe('added');
    expect(read('d/x')).toBe('now a directory');
  });

  it('restores the whole tree from a subdirectory', async () => {
    mkdirSync(join(root, 'sub'));
    expect(await workTree(join(root, 'sub'))).toBe(
      git(['rev-parse', '--show-toplevel'], join(root, 'sub')).trim(),
    );
  });

  it('prunes refs older than the limit', async () => {
    write('one.txt', '1');
    await snapshot(root, PREFIX);
    write('two.txt', '2');
    await snapshot(root, PREFIX);
    expect(await prune(root, PREFIX, 14, Date.now() + 15 * DAY_MS)).toBe(2);
    expect(git(['for-each-ref', PREFIX]).trim()).toBe('');
  });
});
