import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import {
  listProjectSkills,
  parseSkillCommand,
  parseSource,
  placeSkill,
  readManifest,
  removeSkill,
} from '../../lib/skills-sh.ts';

let cwd: string;
let stage: string;

async function stageSkill(name: string, body = 'v1') {
  const dir = join(stage, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), body);
  return { skill: name, dir };
}

async function writeManifestFile(value: unknown) {
  await mkdir(join(cwd, '.pi'), { recursive: true });
  await writeFile(
    join(cwd, '.pi', 'skills-sh.json'),
    typeof value === 'string' ? value : JSON.stringify(value),
  );
}

async function exists(path: string) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'skills-sh-cwd-'));
  stage = await mkdtemp(join(tmpdir(), 'skills-sh-stage-'));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
  await rm(stage, { recursive: true, force: true });
});

describe('parseSkillCommand', () => {
  test.each([
    ['', { kind: 'find', arg: '' }],
    ['react hooks', { kind: 'find', arg: 'react hooks' }],
    ['add a/b@c', { kind: 'add', arg: 'a/b@c' }],
    ['ls', { kind: 'list', arg: '' }],
    ['rm x', { kind: 'remove', arg: 'x' }],
    ['update', { kind: 'update', arg: '' }],
  ])('parses %j', (input, expected) => {
    expect(parseSkillCommand(input)).toEqual(expected);
  });
});

describe('parseSource', () => {
  test('splits owner/repo@skill', () => {
    expect(parseSource('a/b@c')).toEqual({ repo: 'a/b', skill: 'c' });
  });

  test('keeps owner/repo', () => {
    expect(parseSource('a/b')).toEqual({ repo: 'a/b' });
  });

  test('passes URLs through', () => {
    expect(parseSource('https://github.com/a/b')).toEqual({
      repo: 'https://github.com/a/b',
    });
  });
});

describe('readManifest', () => {
  test('returns an empty manifest when the file is missing', async () => {
    expect(await readManifest(cwd)).toEqual({});
  });

  test('rejects invalid JSON', async () => {
    await writeManifestFile('{');
    await expect(readManifest(cwd)).rejects.toThrow(/not valid JSON/);
  });

  test('drops malformed entries', async () => {
    await writeManifestFile({
      version: 1,
      skills: {
        bad: { repo: 1, skill: 'bad', installedAt: 'x' },
        good: { repo: 'a/b', skill: 'good', installedAt: 'x' },
      },
    });
    expect(await readManifest(cwd)).toEqual({
      good: { repo: 'a/b', skill: 'good', installedAt: 'x' },
    });
  });
});

describe('placeSkill', () => {
  test('copies a new skill and records its source', async () => {
    await placeSkill(cwd, 'a/b', await stageSkill('foo'));
    expect(
      await readFile(join(cwd, '.pi', 'skills', 'foo', 'SKILL.md'), 'utf8'),
    ).toBe('v1');
    expect((await readManifest(cwd)).foo?.repo).toBe('a/b');
  });

  test('replaces a tracked skill only when asked', async () => {
    await placeSkill(cwd, 'a/b', await stageSkill('foo'));
    const next = await stageSkill('foo', 'v2');
    await expect(placeSkill(cwd, 'a/b', next)).rejects.toThrow(
      /already installed/,
    );
    await placeSkill(cwd, 'a/b', next, true);
    expect(
      await readFile(join(cwd, '.pi', 'skills', 'foo', 'SKILL.md'), 'utf8'),
    ).toBe('v2');
  });

  test('refuses to overwrite an untracked folder', async () => {
    const local = join(cwd, '.pi', 'skills', 'foo');
    await mkdir(local, { recursive: true });
    await writeFile(join(local, 'SKILL.md'), 'mine');
    await expect(
      placeSkill(cwd, 'a/b', await stageSkill('foo'), true),
    ).rejects.toThrow(/not installed by \/skill/);
    expect(await readFile(join(local, 'SKILL.md'), 'utf8')).toBe('mine');
  });

  test('rejects unsafe folder names', async () => {
    await expect(
      placeSkill(cwd, 'a/b', await stageSkill('Bad Name')),
    ).rejects.toThrow(/Unsafe/);
  });
});

describe('removeSkill', () => {
  test('removes a tracked skill and its record', async () => {
    await placeSkill(cwd, 'a/b', await stageSkill('foo'));
    await removeSkill(cwd, 'foo');
    expect(await exists(join(cwd, '.pi', 'skills', 'foo'))).toBe(false);
    expect(await readManifest(cwd)).toEqual({});
  });

  test('refuses to remove an untracked skill', async () => {
    const local = join(cwd, '.pi', 'skills', 'foo');
    await mkdir(local, { recursive: true });
    await writeFile(join(local, 'SKILL.md'), 'mine');
    await expect(removeSkill(cwd, 'foo')).rejects.toThrow();
    expect(await exists(local)).toBe(true);
  });
});

describe('listProjectSkills', () => {
  test('reports local, tracked and missing skills', async () => {
    const local = join(cwd, '.pi', 'skills', 'local');
    await mkdir(local, { recursive: true });
    await writeFile(join(local, 'SKILL.md'), 'mine');
    await writeManifestFile({
      version: 1,
      skills: { gone: { repo: 'a/b', skill: 'gone', installedAt: 'x' } },
    });
    expect(await listProjectSkills(cwd)).toEqual([
      {
        name: 'gone',
        record: { repo: 'a/b', skill: 'gone', installedAt: 'x' },
        missing: true,
      },
      { name: 'local', record: undefined, missing: false },
    ]);
  });
});
