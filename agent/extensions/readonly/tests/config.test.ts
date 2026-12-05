import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultConfig, DEFAULT_AGENTS, loadConfig, parseConfig } from '../src/config.ts';

describe('parseConfig', () => {
  it('defaults', () => {
    expect(defaultConfig()).toStrictEqual({
      shortcut: 'ctrl+alt+p',
      autoOnTemplates: ['plan'],
      allowTools: [],
      allowAgents: DEFAULT_AGENTS,
      bashAllow: [],
      savePlans: false,
      plansDir: '.pi/plans',
    });
    expect(DEFAULT_AGENTS).toStrictEqual(['scout', 'planner', 'plan-critic', 'architect', 'researcher']);
  });

  it('reads every key', () => {
    const { config, warnings } = parseConfig(
      {
        shortcut: 'ctrl+shift+p',
        autoOnTemplates: ['plan', 'design'],
        allowTools: ['custom'],
        allowAgents: ['scout'],
        bash: { allow: { add: [['make', '-n']] } },
        savePlans: true,
        plansDir: 'plans',
      },
      'p.json',
    );

    expect(warnings).toStrictEqual([]);
    expect(config).toStrictEqual({
      shortcut: 'ctrl+shift+p',
      autoOnTemplates: ['plan', 'design'],
      allowTools: ['custom'],
      allowAgents: ['scout'],
      bashAllow: [['make', '-n']],
      savePlans: true,
      plansDir: 'plans',
    });
  });

  it('rejects tools that can reach other tools, with one warning', () => {
    const { config, warnings } = parseConfig(
      { allowTools: ['codemode', 'tool_search', 'SubagentWorkflow', 'steer_subagent', 'TaskExecute', 'ok'] },
      'p.json',
    );

    expect(config.allowTools).toStrictEqual(['ok']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('codemode, tool_search, SubagentWorkflow, steer_subagent, TaskExecute');
  });

  it.each([
    ['not an object', []],
    ['bad shortcut', { shortcut: 'ctrl alt p' }],
    ['bad templates', { autoOnTemplates: 'plan' }],
    ['bad bash.allow.add', { bash: { allow: { add: ['make'] } } }],
    ['empty prefix', { bash: { allow: { add: [[]] } } }],
    ['bad savePlans', { savePlans: 'yes', allowAgents: ['x'] }],
  ])('gives the defaults and one warning for %s', (_name, json) => {
    const { config, warnings } = parseConfig(json, 'p.json');

    expect(config).toStrictEqual(defaultConfig());
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('p.json');
  });
});

describe('loadConfig', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      dirs.splice(0).map(async (dir) => {
        await rm(dir, { recursive: true, force: true });
      }),
    );
  });

  it('gives defaults and one warning for a file that is not JSON, none for a missing one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'readonly-cfg-'));
    dirs.push(dir);
    const path = join(dir, 'readonly.json');

    await expect(loadConfig(path)).resolves.toStrictEqual({ config: defaultConfig(), warnings: [] });

    await writeFile(path, '{ nope');
    const loaded = await loadConfig(path);

    expect(loaded.config).toStrictEqual(defaultConfig());
    expect(loaded.warnings).toHaveLength(1);
  });
});
