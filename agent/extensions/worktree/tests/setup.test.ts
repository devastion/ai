/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- these conflict with vitest/prefer-strict-boolean-matchers; booleans are asserted with toBe(true|false) */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { copyFiles, copyRefusal, isSecretPath } from '../src/setup.ts';

describe('secret paths', () => {
  it('matches secrets ignoring case, and credential files', () => {
    for (const path of [
      '.env',
      '.ENV',
      'a/.Env.local',
      'k.PEM',
      '.npmrc',
      '.NETRC',
      'x/.pypirc',
      '.git-credentials',
      '.ssh/config',
    ]) {
      expect(isSecretPath(path)).toBe(true);
    }
    for (const path of ['.env.example', '.ENV.EXAMPLE', 'a.txt', 'src/env.ts']) {
      expect(isSecretPath(path)).toBe(false);
    }
  });

  it('refuses secret, absolute and parent paths', () => {
    expect(copyRefusal('.ENV')).toContain('secret');
    expect(copyRefusal('.npmrc')).toContain('secret');
    expect(copyRefusal('/etc/hosts')).toContain('relative');
    expect(copyRefusal('a/../../b')).toContain('relative');
    expect(copyRefusal('ok.txt')).toBeUndefined();
  });
});

describe('copyFiles', () => {
  let base: string;
  let from: string;
  let to: string;

  beforeEach(() => {
    const prefix = join(tmpdir(), 'wt-copy-');
    base = realpathSync(mkdtempSync(prefix));
    from = join(base, 'from');
    to = join(base, 'to');
    mkdirSync(from);
    mkdirSync(to);
  });
  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('copies a plain file into a new subdirectory', async () => {
    mkdirSync(join(from, 'cfg'));
    writeFileSync(join(from, 'cfg', 'a.json'), '{}');
    await expect(copyFiles(from, to, ['cfg/a.json', 'nope'])).resolves.toStrictEqual({
      copied: ['cfg/a.json'],
      skipped: ['nope'],
    });
    const copied = join(to, 'cfg', 'a.json');
    expect(readFileSync(copied, 'utf8')).toBe('{}');
  });

  it('refuses a symlink to a secret file and copies nothing', async () => {
    writeFileSync(join(from, '.env'), 'S=1');
    writeFileSync(join(from, 'ok.txt'), 'ok');
    symlinkSync(join(from, '.env'), join(from, 'innocent.txt'));
    await expect(copyFiles(from, to, ['ok.txt', 'innocent.txt'])).rejects.toThrow('symlink');
    expect(() => readFileSync(join(to, 'ok.txt'))).toThrow('ENOENT');
  });

  it('refuses a source under a symlinked directory', async () => {
    const outside = join(base, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'x.txt'), 'x');
    symlinkSync(outside, join(from, 'link'));
    await expect(copyFiles(from, to, ['link/x.txt'])).rejects.toThrow('symlink');
  });

  it('refuses a target below a symlinked directory', async () => {
    const outside = join(base, 'outside');
    mkdirSync(outside);
    mkdirSync(join(from, 'd'));
    writeFileSync(join(from, 'd', 'x.txt'), 'x');
    symlinkSync(outside, join(to, 'd'));
    await expect(copyFiles(from, to, ['d/x.txt'])).rejects.toThrow('target');
    expect(() => readFileSync(join(outside, 'x.txt'))).toThrow('ENOENT');
  });

  it('refuses a secret and an uppercase env file', async () => {
    writeFileSync(join(from, '.ENV'), 'S=1');
    writeFileSync(join(from, '.npmrc'), 'token');
    await expect(copyFiles(from, to, ['.ENV'])).rejects.toThrow('secret');
    await expect(copyFiles(from, to, ['.npmrc'])).rejects.toThrow('secret');
  });
});
