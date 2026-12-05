import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { realDeps } from '../src/index.ts';
import type { SourceDeps } from '../src/sources.ts';
import { collectSecrets, DEFAULT_ENV_NAMES, MAX_DOTENV_BYTES, parseDotenv } from '../src/sources.ts';

const OPTIONS = { cwd: '/p', envNames: DEFAULT_ENV_NAMES, minValueLength: 8, scanDotenv: true };

function deps(env: Record<string, string>, files: Record<string, string> = {}): SourceDeps {
  return {
    env,
    listDir: () => Object.keys(files),
    fileSize: (path: string) => files[path.replace('/p/', '')]?.length,
    readFile: (path: string) => files[path.replace('/p/', '')],
  };
}

describe('parseDotenv', () => {
  it('parses quotes, export, comments', () => {
    const text = ['# A=ignored12345', 'export A="one two three"', "B='bbbbbbbbb'", 'C=cccccccc # note', 'junk'].join(
      '\n',
    );

    expect(parseDotenv(text)).toStrictEqual([
      { name: 'A', value: 'one two three' },
      { name: 'B', value: 'bbbbbbbbb' },
      { name: 'C', value: 'cccccccc' },
    ]);
  });
});

describe('collectSecrets', () => {
  it('takes env values by name, case-insensitively, with a length floor', () => {
    const secrets = collectSecrets(
      deps({
        GITHUB_TOKEN: 'long-enough-value',
        my_secret: 'another-long-one',
        API_KEY: 'short',
        HOME: '/home/someone/long',
      }),
      OPTIONS,
    );

    expect(secrets.map((s) => s.kind).toSorted()).toStrictEqual(['env:GITHUB_TOKEN', 'env:my_secret']);
  });

  it('reads .env and .env.* but not examples', () => {
    const secrets = collectSecrets(
      deps(
        {},
        {
          '.env': 'DB=dbvalue-12345\nSHORT=abc',
          '.env.local': 'X=localvalue-1',
          '.env.example': 'Y=examplevalue-1',
          'notes.txt': 'Z=notenvvalue-1',
        },
      ),
      OPTIONS,
    );

    expect(secrets.map((s) => s.kind)).toStrictEqual(['dotenv:DB', 'dotenv:X']);
  });

  it('skips .env files when scanDotenv is off', () => {
    const secrets = collectSecrets(deps({}, { '.env': 'DB=dbvalue-12345' }), { ...OPTIONS, scanDotenv: false });

    expect(secrets).toStrictEqual([]);
  });

  it('honours extra env names', () => {
    const secrets = collectSecrets(deps({ MY_SALT: 'salty-value-1' }), {
      ...OPTIONS,
      envNames: [...DEFAULT_ENV_NAMES, 'salt'],
    });

    expect(secrets.map((s) => s.kind)).toStrictEqual(['env:MY_SALT']);
  });
});

describe('collectSecrets on a real directory', () => {
  const { source: real } = realDeps();
  const source = { ...real, env: {} };

  it('skips directories, symlinks to directories and oversized files; follows symlinks to files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'redact-src-'));
    mkdirSync(join(dir, 'real-dir'));
    mkdirSync(join(dir, '.env.dir'));
    symlinkSync(join(dir, 'real-dir'), join(dir, '.env.linkdir'));
    writeFileSync(join(dir, '.env.big'), `BIG=bigvalue-12345\n${'#'.repeat(MAX_DOTENV_BYTES)}`);
    writeFileSync(join(dir, 'target.txt'), 'LINKED=linkedvalue-1\n');
    symlinkSync(join(dir, 'target.txt'), join(dir, '.env.linkfile'));
    writeFileSync(join(dir, '.env'), 'OK=okvalue-12345\n');
    const secrets = collectSecrets(source, { ...OPTIONS, cwd: dir });

    expect(secrets.map((s) => s.kind).toSorted()).toStrictEqual(['dotenv:LINKED', 'dotenv:OK']);
  });
});
