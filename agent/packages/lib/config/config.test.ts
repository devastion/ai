import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { describeError } from '../guards/index.ts';
import { createConfigLoader, createLayeredConfigLoader, isMissingFile, readJsonFile } from './index.ts';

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

describe('createConfigLoader', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'agent-lib-load-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const load = createConfigLoader<unknown>({
    name: 'demo',
    defaultPath: () => 'unused.json',
    parse: (value, source) => ({ config: value, warnings: [source] }),
    defaults: () => 'default',
  });

  it('parses a valid file and passes its path', async () => {
    const path = join(dir, 'a.json');
    await writeFile(path, '{"a":1}');

    await expect(load(path)).resolves.toStrictEqual({ config: { a: 1 }, warnings: [path] });
  });

  it('gives the defaults silently for a missing file', async () => {
    await expect(load(join(dir, 'none.json'))).resolves.toStrictEqual({
      config: 'default',
      warnings: [],
    });
  });

  it('warns with name and path for invalid JSON', async () => {
    const path = join(dir, 'bad.json');
    await writeFile(path, '{');
    const result = await load(path);

    expect(result.config).toBe('default');
    expect(result.warnings[0]).toMatch(/^demo: .*bad\.json is not valid JSON/u);
  });

  it('warns for an unreadable path', async () => {
    const result = await load(dir);

    expect(result.warnings[0]).toContain('demo: cannot read');
  });

  it('reads the default path when none is given', async () => {
    const path = join(dir, 'default.json');
    await writeFile(path, '1');
    const loader = createConfigLoader<unknown>({
      name: 'demo',
      defaultPath: () => path,
      parse: (value) => ({ config: value, warnings: [] }),
      defaults: () => 'default',
    });

    await expect(loader()).resolves.toStrictEqual({ config: 1, warnings: [] });
  });
});

describe('createLayeredConfigLoader', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'agent-lib-layers-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const load = createLayeredConfigLoader<Record<string, unknown>, Record<string, unknown>>({
    name: 'demo',
    base: { base: true },
    parse: (value) => ({ partial: value as Record<string, unknown>, warnings: [] }),
    merge: (config, partial) => ({ ...config, ...partial }),
  });

  it('lets the project file override the global one', async () => {
    const globalPath = join(dir, 'g.json');
    const projectPath = join(dir, 'p.json');
    await writeFile(globalPath, '{"a":1,"b":1}');
    await writeFile(projectPath, '{"b":2}');

    await expect(load({ globalPath, projectPath })).resolves.toStrictEqual({
      config: { base: true, a: 1, b: 2 },
      warnings: [],
    });
  });

  it('skips missing files and an absent project path silently', async () => {
    await expect(load({ globalPath: join(dir, 'none.json'), projectPath: undefined })).resolves.toStrictEqual({
      config: { base: true },
      warnings: [],
    });
  });

  it('warns about a broken file and keeps the other layer', async () => {
    const globalPath = join(dir, 'g.json');
    const projectPath = join(dir, 'p.json');
    await writeFile(globalPath, '{');
    await writeFile(projectPath, '{"b":2}');
    const result = await load({ globalPath, projectPath });

    expect(result.config).toStrictEqual({ base: true, b: 2 });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('demo: cannot read');
  });
});
