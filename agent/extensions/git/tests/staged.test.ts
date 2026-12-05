import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseStagedRaw } from '../src/staged.ts';

function gitWithEnv(dir: string, inherited: NodeJS.ProcessEnv, ...args: string[]): Buffer {
  const cleanEnv = Object.fromEntries(
    Object.entries(inherited).filter(([key]) => !key.toUpperCase().startsWith('GIT_')),
  );
  const result = spawnSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], {
    env: {
      ...cleanEnv,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
    },
    timeout: 5000,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(result.stderr.toString());
  }
  return result.stdout;
}

function git(dir: string, ...args: string[]): Buffer {
  return gitWithEnv(dir, process.env, ...args);
}

function capture(dir: string): Buffer {
  return git(
    dir,
    'diff',
    '--cached',
    '--raw',
    '-z',
    '--no-abbrev',
    '--no-ext-diff',
    '--no-textconv',
    '--find-renames',
    '--ita-invisible-in-index',
    '--ignore-submodules=none',
  );
}

describe('parseStagedRaw', () => {
  it('parses actual cached Git output without using worktree content', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staged-raw-'));
    try {
      git(dir, 'init', '-q');
      for (const name of ['delete', 'rename', 'partial']) {
        writeFileSync(join(dir, name), `original ${name}\n`);
      }
      git(dir, 'add', '--all');
      const tree = git(dir, 'write-tree').toString().trim();
      const commit = git(dir, 'commit-tree', tree, '-m', 'fixture').toString().trim();
      git(dir, 'update-ref', 'HEAD', commit);
      unlinkSync(join(dir, 'delete'));
      renameSync(join(dir, 'rename'), join(dir, 'renamed\nfile'));
      writeFileSync(join(dir, 'addition'), 'added\n');
      writeFileSync(join(dir, 'partial'), 'staged content\n');
      git(dir, 'add', '--all');
      const stagedOid = git(dir, 'rev-parse', ':partial').toString().trim();
      writeFileSync(join(dir, 'partial'), 'unstaged content\n');
      const raw = capture(dir);
      const original = Buffer.from(raw);
      const records = parseStagedRaw(raw);

      expect(raw).toStrictEqual(original);
      expect(
        records.map((record) => [
          record.id,
          record.status,
          record.sourcePath?.toString() ?? null,
          record.destinationPath?.toString() ?? null,
        ]),
      ).toStrictEqual([
        ['0', 'A', null, 'addition'],
        ['1', 'D', 'delete', null],
        ['2', 'M', 'partial', 'partial'],
        ['3', 'R', 'rename', 'renamed\nfile'],
      ]);
      expect(records[2]?.newOid).toBe(stagedOid);
      expect(records[3]?.score).toBe(100);
      expect(records[0]?.newMode).toBe('100644');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('isolates Git subprocesses from hostile inherited routing and config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staged-safe-'));
    const other = mkdtempSync(join(tmpdir(), 'staged-hostile-'));
    try {
      git(dir, 'init', '-q');
      git(other, 'init', '-q');
      writeFileSync(join(other, 'sentinel'), 'untouched');
      git(other, 'add', 'sentinel');
      const before = git(other, 'ls-files', '--stage', '-z');
      const hostile = {
        ...process.env,
        GIT_DIR: join(other, '.git'),
        GIT_WORK_TREE: other,
        GIT_INDEX_FILE: join(other, '.git', 'index'),
        GIT_OBJECT_DIRECTORY: join(other, '.git', 'objects'),
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'core.bare',
        GIT_CONFIG_VALUE_0: 'true',
      };
      writeFileSync(join(dir, 'local'), 'local');
      gitWithEnv(dir, hostile, 'add', 'local');
      const actual = gitWithEnv(dir, hostile, 'rev-parse', '--show-toplevel').toString().trim();
      const local = git(dir, 'ls-files', '-z');
      const after = git(other, 'ls-files', '--stage', '-z');

      expect(actual).toBe(realpathSync(dir));
      expect(local).toStrictEqual(Buffer.from('local\0'));
      expect(after).toStrictEqual(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(other, { recursive: true, force: true });
    }
  });

  it('excludes intent-to-add and includes gitlinks ignored by configuration', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staged-gitlink-'));
    try {
      git(dir, 'init', '-q');
      const tree = git(dir, 'write-tree').toString().trim();
      const commit = git(dir, 'commit-tree', tree, '-m', 'fixture').toString().trim();
      git(dir, 'update-ref', 'HEAD', commit);
      git(dir, 'config', 'diff.ignoreSubmodules', 'all');
      git(dir, 'update-index', '--add', '--cacheinfo', `160000,${commit},submodule`);
      writeFileSync(join(dir, 'intent'), 'not staged');
      git(dir, 'add', '-N', 'intent');
      const records = parseStagedRaw(capture(dir));

      expect(
        records.map((record) => [record.status, record.destinationPath?.toString(), record.newMode, record.newOid]),
      ).toStrictEqual([['A', 'submodule', '160000', commit]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves arbitrary path bytes and handles copies and type changes', () => {
    const oid = 'a'.repeat(40);
    const other = 'b'.repeat(40);
    const input = Buffer.concat([
      Buffer.from(`:100644 100755 ${oid} ${other} C75\0`),
      Buffer.from([255, 10, 0, 254, 0]),
      Buffer.from(`:100644 120000 ${oid} ${other} T\0link\0`),
    ]);
    const records = parseStagedRaw(input);

    expect(records[0]?.sourcePath).toStrictEqual(Buffer.from([255, 10]));
    expect(records[0]?.destinationPath).toStrictEqual(Buffer.from([254]));
    expect(records[1]?.status).toBe('T');

    input.fill(0);

    expect(records[0]?.sourcePath).toStrictEqual(Buffer.from([255, 10]));
    expect(parseStagedRaw(Buffer.alloc(0))).toStrictEqual([]);
  });

  it('rejects malformed or truncated records', () => {
    const oid = 'a'.repeat(40);
    const zero = '0'.repeat(40);
    const valid = `:100644 100644 ${oid} ${oid} M`;
    for (const raw of [
      valid,
      `${valid}\0`,
      `${valid}\0path`,
      `${valid}\0\0`,
      `:100644 100644 ${oid} ${oid} R100\0one\0`,
      `:100644 100644 ${oid} ${oid} R101\0one\0two\0`,
      `:100644 100644 ${oid} ${oid} R\0one\0two\0`,
      `:100644 100644 ${oid} ${oid} X\0path\0`,
      `:100600 100644 ${oid} ${oid} M\0path\0`,
      `:100644 100644 ${oid} ${zero} M\0path\0`,
      `:000000 100644 ${zero} ${oid} D\0path\0`,
      `:100644 100644 ${oid} ${'b'.repeat(64)} M\0path\0`,
      `${valid}\0path\0garbage\0`,
    ]) {
      expect(() => parseStagedRaw(Buffer.from(raw))).toThrow(/raw diff/u);
    }
  });
});
