/* oxlint-disable eslint/max-lines -- Keep private-index tree regressions together. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseStagedRaw } from '../src/staged.ts';
import { buildGroupTrees } from '../src/trees.ts';
import type { PrivateIndexGit } from '../src/trees.ts';

type SyncGit = (args: string[], stdin: Buffer) => Buffer;

function call(run: SyncGit, ...args: string[]): string {
  return run(args, Buffer.alloc(0)).toString().trim();
}

function fail(): Promise<Buffer> {
  return Promise.reject(new Error('git failure'));
}

function trackingRunner(run: PrivateIndexGit, calls: string[][]): PrivateIndexGit {
  return function tracked(args: string[], stdin: Buffer): Promise<Buffer> {
    calls.push(args);
    return run(args, stdin);
  };
}

function fixture(): { dir: string; real: SyncGit; run: PrivateIndexGit; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'trees-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  function invoke(args: string[], stdin: Buffer, privateIndex: boolean): Buffer {
    const result = spawnSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], {
      env: {
        ...env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        ...(privateIndex ? { GIT_INDEX_FILE: join(dir, 'private-index') } : {}),
      },
      input: stdin,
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
  function real(args: string[], stdin: Buffer): Buffer {
    return invoke(args, stdin, false);
  }
  function run(args: string[], stdin: Buffer): Promise<Buffer> {
    return Promise.resolve().then(() => invoke(args, stdin, true));
  }
  call(real, 'init', '-q');
  call(real, 'config', 'user.name', 'Test');
  call(real, 'config', 'user.email', 'test@example.invalid');
  return {
    dir,
    real,
    run,
    close: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function raw(run: SyncGit, base: string, final: string, rename = false): Buffer {
  return run(
    ['diff-tree', '-r', '--raw', '-z', '--no-abbrev', rename ? '-M' : '--no-renames', base, final],
    Buffer.alloc(0),
  );
}

describe('buildGroupTrees', () => {
  it('uses actual rename records and staged blobs, leaving the real index unchanged', async () => {
    const { dir, real, run, close } = fixture();
    try {
      writeFileSync(join(dir, 'old'), 'original\n');
      writeFileSync(join(dir, 'partial'), 'base\n');
      call(real, 'add', '.');
      call(real, 'commit', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      renameSync(join(dir, 'old'), join(dir, 'new'));
      writeFileSync(join(dir, 'partial'), 'staged\n');
      call(real, 'add', '-A');
      writeFileSync(join(dir, 'partial'), 'worktree\n');
      const final = call(real, 'write-tree');
      const index = readFileSync(join(dir, '.git', 'index'));
      const records = parseStagedRaw(raw(real, base, final, true));

      expect(records.map((record) => record.status)).toContain('R');

      const plan = records.map((record) => ({ ids: [record.id], message: 'Change' }));
      const trees = await buildGroupTrees(run, plan, records, base, final);

      expect(trees).toHaveLength(2);
      expect(trees.at(-1)).toBe(final);
      expect(call(real, 'show', `${final}:partial`)).toBe('staged');
      expect(readFileSync(join(dir, 'partial'), 'utf8')).toBe('worktree\n');
      expect(readFileSync(join(dir, '.git', 'index'))).toStrictEqual(index);

      await expect(buildGroupTrees(run, plan, records, base, base)).rejects.toThrow('Staged tree delta mismatch');
      await expect(buildGroupTrees(run, [{ ids: ['unknown'], message: 'x' }], records, base, final)).rejects.toThrow(
        /unknown/iu,
      );

      await expect(buildGroupTrees(run, [plan[0]!, plan[0]!], records, base, final)).rejects.toThrow(/duplicate/iu);
      await expect(buildGroupTrees(run, [plan[0]!], records, base, final)).rejects.toThrow('Incomplete plan');
      await expect(buildGroupTrees(run, plan, [records[0]!, records[0]!], base, final)).rejects.toThrow(
        /duplicate record ID/iu,
      );

      await expect(buildGroupTrees(fail, plan, records, base, final)).rejects.toThrow('git failure');
      expect(readFileSync(join(dir, '.git', 'index'))).toStrictEqual(index);
    } finally {
      close();
    }
  });

  it('binds group trees to the original records and plan while Git is pending', async () => {
    const { dir, real, run, close } = fixture();
    try {
      call(real, 'commit', '--allow-empty', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      writeFileSync(join(dir, 'one'), 'first');
      writeFileSync(join(dir, 'two'), 'second');
      call(real, 'add', '.');
      const final = call(real, 'write-tree');
      const records = parseStagedRaw(raw(real, base, final));
      const plan = records.map((record) => ({ ids: [record.id], message: 'change' }));
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      // oxlint-disable-next-line eslint/no-inner-declarations -- The runner captures this fixture's gate.
      async function delayed(args: string[], stdin: Buffer): Promise<Buffer> {
        if (first) {
          first = false;
          await gate;
        }
        return run(args, stdin);
      }
      const result = buildGroupTrees(delayed, plan, records, base, final);
      const firstPath = Buffer.from(records[0]!.destinationPath!);
      records[1]!.destinationPath!.copy(records[0]!.destinationPath!);
      firstPath.copy(records[1]!.destinationPath!);
      const firstOid = records[0]!.newOid;
      records[0]!.newOid = records[1]!.newOid;
      records[1]!.newOid = firstOid;
      plan[0]!.ids[0] = plan[1]!.ids[0]!;
      plan.reverse();
      records.reverse();
      release();
      const trees = await result;

      expect(call(real, 'ls-tree', '--name-only', trees[0]!)).toBe('one');
      expect(trees.at(-1)).toBe(final);
    } finally {
      close();
    }
  });

  it('awaits each Git invocation and stops on rejection without touching the real index', async () => {
    const { dir, real, run, close } = fixture();
    try {
      call(real, 'commit', '--allow-empty', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      writeFileSync(join(dir, 'first'), 'first');
      writeFileSync(join(dir, 'second'), 'second');
      call(real, 'add', '.');
      const final = call(real, 'write-tree');
      const index = readFileSync(join(dir, '.git', 'index'));
      const records = parseStagedRaw(raw(real, base, final));
      const plan = records.map((record) => ({ ids: [record.id], message: 'change' }));
      const calls: string[] = [];
      let pending = false;
      // oxlint-disable-next-line eslint/no-inner-declarations -- The runner captures this fixture's state.
      async function sequential(args: string[], stdin: Buffer): Promise<Buffer> {
        expect(pending).toStrictEqual(false);

        pending = true;
        calls.push(args[1]!);
        await Promise.resolve();
        try {
          return await run(args, stdin);
        } finally {
          pending = false;
        }
      }

      await expect(buildGroupTrees(sequential, plan, records, base, final)).resolves.toHaveLength(2);
      expect(calls).toStrictEqual([
        'diff-tree',
        'read-tree',
        'update-index',
        'write-tree',
        'diff-tree',
        'update-index',
        'write-tree',
        'diff-tree',
      ]);

      calls.length = 0;
      // oxlint-disable-next-line eslint/no-inner-declarations -- The runner captures this fixture's state.
      function rejecting(args: string[], stdin: Buffer): Promise<Buffer> {
        if (args[1] === 'write-tree') {
          calls.push(args[1]);
          return fail();
        }
        return sequential(args, stdin);
      }

      await expect(buildGroupTrees(rejecting, plan, records, base, final)).rejects.toThrow('git failure');
      expect(calls).toStrictEqual(['diff-tree', 'read-tree', 'update-index', 'write-tree']);
      expect(readFileSync(join(dir, '.git', 'index'))).toStrictEqual(index);
    } finally {
      close();
    }
  });

  it('rejects a forged transient unstaged blob before mutating the private index', async () => {
    const { dir, real, run, close } = fixture();
    try {
      call(real, 'commit', '--allow-empty', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      writeFileSync(join(dir, 'staged'), 'staged');
      call(real, 'add', 'staged');
      const final = call(real, 'write-tree');
      const records = parseStagedRaw(raw(real, base, final));
      const blob = real(['hash-object', '-w', '--stdin'], Buffer.from('unstaged secret')).toString().trim();
      const zero = '0'.repeat(base.length);
      const forged = parseStagedRaw(
        Buffer.from(`:000000 100644 ${zero} ${blob} A\0secret\0:100644 000000 ${blob} ${zero} D\0secret\0`),
      );
      forged[0]!.id = 'forged-add';
      forged[1]!.id = 'forged-delete';
      const all = [...records, ...forged];
      const calls: string[][] = [];
      const tracked = trackingRunner(run, calls);

      await expect(
        buildGroupTrees(
          tracked,
          all.map((record) => ({ ids: [record.id], message: 'x' })),
          all,
          base,
          final,
        ),
      ).rejects.toThrow('Overlapping record paths');
      expect(calls.some((args) => args.includes('read-tree') || args.includes('update-index'))).toBe(false);

      const altered = [{ ...records[0]!, newOid: blob }];

      await expect(
        buildGroupTrees(tracked, [{ ids: [altered[0]!.id], message: 'x' }], altered, base, final),
      ).rejects.toThrow('Staged tree delta mismatch');
      expect(calls.some((args) => args.includes('read-tree') || args.includes('update-index'))).toBe(false);
    } finally {
      close();
    }
  });

  it('ignores actual replacement tree objects', async () => {
    const { dir, real, run, close } = fixture();
    try {
      call(real, 'commit', '--allow-empty', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      writeFileSync(join(dir, 'staged'), 'staged');
      call(real, 'add', 'staged');
      const final = call(real, 'write-tree');
      const records = parseStagedRaw(raw(real, base, final));
      call(real, 'replace', base, final);

      await expect(
        buildGroupTrees(run, [{ ids: [records[0]!.id], message: 'x' }], records, base, final),
      ).resolves.toStrictEqual([final]);
    } finally {
      close();
    }
  });

  it('rejects adding a/b before deleting the conflicting a', async () => {
    const { dir, real, run, close } = fixture();
    try {
      writeFileSync(join(dir, 'a'), 'old');
      call(real, 'add', '.');
      call(real, 'commit', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      rmSync(join(dir, 'a'));
      call(real, 'rm', '-q', 'a');
      const blob = call(real, 'hash-object', '-w', '--stdin');
      real(['update-index', '--add', '--cacheinfo', '100644', blob, 'a/b'], Buffer.alloc(0));
      const final = call(real, 'write-tree');
      const records = parseStagedRaw(raw(real, base, final));
      const added = records.find((record) => record.status === 'A')!;
      const deleted = records.find((record) => record.status === 'D')!;
      const plan = [
        { ids: [added.id], message: 'add' },
        { ids: [deleted.id], message: 'delete' },
      ];

      await expect(buildGroupTrees(run, plan, records, base, final)).rejects.toThrow(/conflict|mismatch|error/iu);
    } finally {
      close();
    }
  });

  it('preserves non-UTF8 path bytes when the filesystem supports them', async (context) => {
    const { dir, real, run, close } = fixture();
    try {
      call(real, 'commit', '--allow-empty', '-qm', 'base');
      const base = call(real, 'rev-parse', 'HEAD^{tree}');
      const path = Buffer.concat([Buffer.from(`${dir}/`), Buffer.from([0x66, 0x80])]);
      try {
        writeFileSync(path, 'bytes');
      } catch {
        context.skip();
        return;
      }
      call(real, 'add', '-A');
      const final = call(real, 'write-tree');
      const records = parseStagedRaw(raw(real, base, final));

      expect(records[0]?.destinationPath).toStrictEqual(Buffer.from([0x66, 0x80]));

      const plan = records.map((record) => ({ ids: [record.id], message: 'bytes' }));

      await expect(buildGroupTrees(run, plan, records, base, final)).resolves.toStrictEqual([final]);
    } finally {
      close();
    }
  });
});
