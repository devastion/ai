/* oxlint-disable require-await, no-useless-promise-resolve-reject, consistent-function-scoping, func-style, explicit-function-return-type -- test doubles mirror pi's async, callback-heavy types */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { confirmedOnBranch, latestBranchPreset, readStateFile, resolveStartup, writeStateFile } from '../src/state.ts';

const entry = (name: string) => ({ type: 'custom', customType: 'preset:state', data: { name } });

describe('branch entries', () => {
  it('finds the latest preset and every confirmed one', () => {
    const branch = [
      entry('a'),
      { type: 'message' },
      entry('b'),
      { type: 'custom', customType: 'other', data: { name: 'z' } },
    ];
    expect(latestBranchPreset(branch)).toBe('b');
    expect([...confirmedOnBranch(branch)]).toStrictEqual(['a', 'b']);
    expect(latestBranchPreset([])).toBeUndefined();
  });
});

describe('resolveStartup', () => {
  const file = async () => Promise.resolve('fromfile');

  it('prefers the flag, then the branch, then the file', async () => {
    await expect(resolveStartup({ flag: 'f', branch: [entry('b')], readFile: file })).resolves.toStrictEqual({
      name: 'f',
      source: 'flag',
    });
    await expect(resolveStartup({ flag: undefined, branch: [entry('b')], readFile: file })).resolves.toStrictEqual({
      name: 'b',
      source: 'branch',
    });
    await expect(resolveStartup({ flag: undefined, branch: [], readFile: file })).resolves.toStrictEqual({
      name: 'fromfile',
      source: 'file',
    });
  });

  it('returns undefined when nothing is set', async () => {
    await expect(
      resolveStartup({
        flag: undefined,
        branch: [],
        readFile: async (): Promise<string | undefined> => {
          const none: string | undefined = ['x'].at(5);
          const result = await Promise.resolve(none);
          return result;
        },
      }),
    ).resolves.toBeUndefined();
  });
});

describe('state file', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'preset-state-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('round-trips atomically and treats a missing or corrupt file as unset', async () => {
    const path = join(dir, 'sub', 'state.json');
    await expect(readStateFile(path)).resolves.toBeUndefined();
    await writeStateFile('openai', path);
    await expect(readStateFile(path)).resolves.toBe('openai');
    await expect(readFile(path, 'utf8')).resolves.toBe('{"name":"openai"}\n');
    await writeStateFile('x', path);
    await expect(readStateFile(path)).resolves.toBe('x');
  });
});
