/* oxlint-disable typescript/prefer-readonly-parameter-types -- test callbacks and fixtures use plain mutable records */
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { allowedRoots, isInsideRoots, matchesGlob, nodePathDeps, resolvePath } from '../src/paths.ts';
import type { PathDeps } from '../src/paths.ts';

function enoent(): Error {
  return Object.assign(new Error('missing'), { code: 'ENOENT' });
}

const fakeDeps: PathDeps = {
  realpath: (target) => {
    if (target === '/' || target === '/repo' || target === '/etc') {
      return target;
    }
    if (target.startsWith('/repo/link')) {
      return target.replace('/repo/link', '/etc');
    }
    throw enoent();
  },
  homedir: () => '/home/u',
  tmpdir: () => '/tmp',
  caseInsensitive: false,
};

describe('resolvePath', () => {
  it.each([
    ['~/a/../b', '/home/u/b'],
    ['$HOME/x', '/home/u/x'],
    ['./src/../lib/x.ts', '/repo/lib/x.ts'],
    ['link/hosts', '/etc/hosts'],
  ])('%s → %s', (raw, resolved) => {
    expect(resolvePath(raw, '/repo', fakeDeps)).toBe(resolved);
  });

  it('rethrows errors other than missing paths', () => {
    const deps: PathDeps = {
      ...fakeDeps,
      realpath: () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' });
      },
    };
    expect(() => resolvePath('/x', '/repo', deps)).toThrow('denied');
  });
});

describe('resolvePath on a real file system', () => {
  let dir = '';
  let outside = '';
  beforeEach(async () => {
    const made = await mkdtemp(join(tmpdir(), 'guard-paths-'));
    dir = await realpath(made);
    const other = await mkdtemp(join(tmpdir(), 'guard-outside-'));
    outside = await realpath(other);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it('resolves a symlink that points outside', async () => {
    await symlink(outside, join(dir, 'link'));
    expect(resolvePath('link/new.txt', dir, nodePathDeps)).toBe(join(outside, 'new.txt'));
  });

  it('resolves a path that does not exist yet', async () => {
    await mkdir(join(dir, 'a'));
    expect(resolvePath('a/b/c.txt', dir, nodePathDeps)).toBe(join(dir, 'a/b/c.txt'));
  });
});

describe('roots', () => {
  it('allows cwd, extra roots and the temp directory', () => {
    const roots = allowedRoots('/repo', ['~/shared'], fakeDeps);
    expect(roots).toStrictEqual(['/repo', '/home/u/shared', '/tmp']);
  });

  it.each([
    ['/repo', ['/repo'], true],
    ['/repo/a', ['/repo'], true],
    ['/repository', ['/repo'], false],
    ['/anything', ['/'], true],
  ])('%s inside %j → %s', (target, roots, inside) => {
    expect(isInsideRoots(target, roots)).toBe(inside);
  });
});

describe('matchesGlob', () => {
  it.each([
    ['/repo/.env', '**/.env', true],
    ['/repo/a/.env.production', '**/.env.*', true],
    ['/repo/.git/config', '**/.git/**', true],
    ['/home/u/.ssh/id_rsa', '~/.ssh/**', true],
    ['/repo/a.ts', '**/.env', false],
  ])('%s against %s → %s', (target, glob, matched) => {
    expect(matchesGlob(target, glob, fakeDeps)).toBe(matched);
  });

  it('ignores case when the file system does', () => {
    const deps = { ...fakeDeps, caseInsensitive: true };
    expect([matchesGlob('/repo/.ENV', '**/.env', deps), matchesGlob('/repo/.ENV', '**/.env', fakeDeps)]).toStrictEqual([
      true,
      false,
    ]);
  });
});
