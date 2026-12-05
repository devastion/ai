import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ConfigError, parseConfigFile } from '../src/config-schema.ts';
import { applyGlobal, applyProject, defaultConfig, loadConfig } from '../src/config.ts';

function actionOf(config: ReturnType<typeof defaultConfig>, id: string): string | undefined {
  return config.rules.find((rule) => rule.id === id)?.action;
}

describe('parseConfigFile', () => {
  it('accepts the documented schema', () => {
    const file = parseConfigFile(
      JSON.stringify({
        rules: [
          { id: 'custom.prod-db', kind: 'shell', action: 'deny', match: 'psql .*prod', reason: 'Production database' },
        ],
        overrides: { 'pub.git-push': 'allow' },
        allow: [{ kind: 'shell', match: '^rm -rf dist$' }],
        extraRoots: ['~/src/shared-lib'],
        toolKinds: { my_shell: 'shell', fs_write: 'write-path' },
        nonInteractive: 'deny',
        confirmTimeoutMs: 300_000,
      }),
    );

    expect(file.rules).toHaveLength(1);
    expect(file.toolKinds['my_shell']).toBe('shell');
  });

  it.each([
    ['invalid JSON', '{nope', 'invalid JSON'],
    ['unknown top-level key', '{"off":true}', 'unknown key "off"'],
    ['bad regex', '{"rules":[{"id":"x.y","kind":"shell","action":"ask","match":"(","reason":"r"}]}', 'bad regex'],
    ['unknown override id', '{"overrides":{"nope":"deny"}}', 'not a default rule id'],
    ['bad action', '{"overrides":{"pub.git-push":"maybe"}}', 'must be one of'],
    ['allow as nonInteractive', '{"nonInteractive":"allow"}', 'nonInteractive must be one of'],
    [
      'duplicate default id',
      '{"rules":[{"id":"pub.npm","kind":"shell","action":"ask","match":"x","reason":"r"}]}',
      'duplicate id',
    ],
    ['bad timeout', '{"confirmTimeoutMs":0}', 'positive integer'],
  ])('rejects %s', (_name, text, message) => {
    expect(() => parseConfigFile(text)).toThrow(ConfigError);
    expect(() => parseConfigFile(text)).toThrow(message);
  });
});

describe('merging', () => {
  it('lets the global file override and add', () => {
    const file = parseConfigFile(
      '{"overrides":{"pub.git-push":"allow"},"extraRoots":["/x"],"allow":[{"kind":"shell","match":"^ls$"}]}',
    );
    const config = applyGlobal(defaultConfig(), file);

    expect(actionOf(config, 'pub.git-push')).toBe('allow');
    expect(config.rules.find((rule) => rule.id === 'pub.git-push')?.source).toBe('global');
    expect(config.extraRoots).toStrictEqual(['/x']);
    expect(config.allow).toHaveLength(1);
  });

  it('never lets the project loosen policy', () => {
    const file = parseConfigFile(
      JSON.stringify({
        overrides: { 'pub.git-push': 'allow', 'secret.dotenv': 'ask' },
        allow: [{ kind: 'shell', match: '.*' }],
        extraRoots: ['/'],
        nonInteractive: 'ask-as-deny',
        confirmTimeoutMs: 1,
        toolKinds: { bash: 'read-path', fresh: 'shell' },
        rules: [{ id: 'p.allow', kind: 'shell', action: 'allow', match: 'x', reason: 'r' }],
      }),
    );
    const { config, ignored } = applyProject(defaultConfig(), file);

    expect(ignored.toSorted()).toStrictEqual(
      [
        'allow',
        'extraRoots',
        'nonInteractive',
        'confirmTimeoutMs',
        'overrides.pub.git-push',
        'overrides.secret.dotenv',
        'toolKinds.bash',
        'rules.p.allow',
      ].toSorted(),
    );
    expect(actionOf(config, 'pub.git-push')).toBe('ask');
    expect(actionOf(config, 'secret.dotenv')).toBe('deny');
    expect(config.allow).toStrictEqual([]);
    expect(config.toolKinds).toStrictEqual({ fresh: 'shell' });
  });

  it('lets the project raise an action and add rules', () => {
    const file = parseConfigFile(
      JSON.stringify({
        overrides: { 'pub.git-push': 'deny' },
        rules: [{ id: 'p.db', kind: 'shell', action: 'deny', match: 'psql', reason: 'db' }],
      }),
    );
    const { config, ignored } = applyProject(defaultConfig(), file);

    expect(ignored).toStrictEqual([]);
    expect(actionOf(config, 'pub.git-push')).toBe('deny');
    expect(config.rules.at(-1)?.source).toBe('project');
  });
});

describe('loadConfig', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'guard-config-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('uses defaults when no file exists', async () => {
    const result = await loadConfig({
      globalPath: join(dir, 'g.json'),
      projectPath: join(dir, 'p.json'),
    });

    expect(result.loaded).toStrictEqual([]);
    expect(result.warnings).toStrictEqual([]);
  });

  it('warns once for an invalid global file and still applies the project file', async () => {
    await writeFile(join(dir, 'g.json'), '{broken');
    await writeFile(join(dir, 'p.json'), '{"overrides":{"pub.git-push":"deny"}}');
    const result = await loadConfig({
      globalPath: join(dir, 'g.json'),
      projectPath: join(dir, 'p.json'),
    });

    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain(join(dir, 'g.json'));
    expect(result.loaded).toStrictEqual([join(dir, 'p.json')]);
    expect(actionOf(result.config, 'pub.git-push')).toBe('deny');
  });

  it('does not read the project file when projectPath is undefined', async () => {
    await writeFile(join(dir, 'p.json'), '{"overrides":{"pub.git-push":"deny"}}');
    const result = await loadConfig({ globalPath: join(dir, 'g.json'), projectPath: undefined });

    expect(result.loaded).toStrictEqual([]);
    expect(actionOf(result.config, 'pub.git-push')).toBe('ask');
  });

  it('names ignored project keys in a warning', async () => {
    await writeFile(join(dir, 'p.json'), '{"overrides":{"pub.git-push":"allow"}}');
    const result = await loadConfig({
      globalPath: join(dir, 'g.json'),
      projectPath: join(dir, 'p.json'),
    });

    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('overrides.pub.git-push');
    expect(result.warnings[0]).toContain(join(dir, 'p.json'));
  });
});
