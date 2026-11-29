import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { describeError, isMissingFile, readJsonFile } from './index.ts';

describe('readJsonFile', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'agent-lib-config-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('parses a valid file', async () => {
    const path = join(dir, 'a.json');
    await writeFile(path, '{"a":1}');
    await expect(readJsonFile(path)).resolves.toStrictEqual({ kind: 'ok', value: { a: 1 } });
  });

  it('reports a missing file without an error', async () => {
    await expect(readJsonFile(join(dir, 'none.json'))).resolves.toStrictEqual({ kind: 'missing' });
  });

  it('reports invalid JSON', async () => {
    const path = join(dir, 'bad.json');
    await writeFile(path, '{');
    const result = await readJsonFile(path);
    expect(result.kind).toBe('invalid');
  });

  it('reports an unreadable path', async () => {
    const result = await readJsonFile(dir);
    expect(result.kind).toBe('unreadable');
  });
});

describe('helpers', () => {
  it('detects ENOENT and describes errors', () => {
    const missing = Object.assign(new Error('x'), { code: 'ENOENT' });
    expect([missing, new Error('x')].map((e: unknown) => isMissingFile(e))).toStrictEqual([true, false]);
    expect(describeError(new Error('boom'))).toBe('boom');
    expect(describeError('plain')).toBe('plain');
  });
});
