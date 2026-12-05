/* oxlint-disable require-await, no-empty-function -- test doubles mirror pi's async, callback-heavy types */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import preset from '../src/index.ts';
import { ALL_MODELS, fakeRegistry, makePreset } from './fixtures.ts';

const ENV_KEY = 'PI_CODING_AGENT_DIR';

type Setup = {
  authed?: string[];
  idle?: boolean;
  confirm?: boolean;
  branch?: unknown[];
  flags?: Record<string, string>;
  hasUI?: boolean;
};

function last(record: ReturnType<typeof createUiRecord>): string | undefined {
  return record.notifications.at(-1)?.message;
}

describe('preset extension', () => {
  let dir = '';
  let previous: string | undefined;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'preset-ext-'));
    previous = process.env[ENV_KEY];
    process.env[ENV_KEY] = dir;
    await writeFile(
      join(dir, 'presets.json'),
      JSON.stringify({
        a: makePreset('a', { instructions: 'Prefer short answers.' }),
        b: makePreset('b', { confirm: 'Risky. Continue?' }),
      }),
    );
  });

  afterEach(async () => {
    if (previous === undefined) {
      Reflect.deleteProperty(process.env, ENV_KEY);
    } else {
      process.env[ENV_KEY] = previous;
    }
    await rm(dir, { recursive: true, force: true });
  });

  async function start(setup: Setup = {}) {
    const core = createFakePiCore();
    const record = createUiRecord();
    const calls = { models: [] as string[], thinking: [] as string[], confirms: [] as string[] };
    const state = {
      idle: setup.idle ?? true,
      branch: setup.branch ?? [],
      model: undefined as { provider: string; id: string } | undefined,
      thinking: 'high',
      setModelOk: true,
    };
    const authed = setup.authed ?? ['a', 'b'];
    const known: string[] = [...ALL_MODELS];
    const registry = fakeRegistry(known, authed);
    Object.assign(core.api, {
      setModel: async (model: string) => {
        calls.models.push(model);
        if (!state.setModelOk || !authed.includes(model.split('/')[0] ?? '')) {
          return false;
        }
        const [provider = '', id = ''] = model.split('/');
        state.model = { provider, id };
        state.thinking = 'low';
        return true;
      },
      setThinkingLevel: (level: string) => {
        calls.thinking.push(level);
        state.thinking = state.model?.id === 'small' ? 'off' : level;
      },
      getThinkingLevel: () => state.thinking,
      getFlag: (name: string) => setup.flags?.[name],
      registerShortcut: () => {},
      appendEntry: (type: string, data: unknown) => {
        core.entries.push({ type, data });
        state.branch.push({ type: 'custom', customType: type, data });
      },
    });
    const ctx = {
      cwd: dir,
      get model() {
        return state.model;
      },
      hasUI: setup.hasUI ?? true,
      isIdle: () => state.idle,
      isProjectTrusted: () => false,
      modelRegistry: registry,
      sessionManager: { getBranch: () => state.branch },
      ui: {
        ...recordingUi(record),
        confirm: async (title: string) => {
          calls.confirms.push(title);
          return setup.confirm ?? true;
        },
        select: async () => {},
      },
    };
    await preset(core.api);
    await core.emit('session_start', { reason: 'startup' }, ctx);
    return { core, ctx, record, calls, state, authed, known };
  }

  it('selects a preset named main with and without --session', async () => {
    await writeFile(join(dir, 'presets.json'), JSON.stringify({ main: makePreset('a') }));
    const t = await start();
    await t.core.command('preset', 'main --session', t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big']);
    expect(t.core.entries).toStrictEqual([{ type: 'preset:state', data: { name: 'main' } }]);
    await expect(readFile(join(dir, 'preset-state.json'), 'utf8')).rejects.toThrow(/ENOENT/u);

    await t.core.command('preset', 'main mid', t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big', 'a/medium']);

    await t.core.command('preset', 'main', t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big', 'a/medium', 'a/big']);
    await expect(readFile(join(dir, 'preset-state.json'), 'utf8')).resolves.toBe('{"name":"main"}\n');

    await t.core.command('preset', 'main invalid', t.ctx);

    expect(last(t.record)).toContain('Usage:');
    expect(t.calls.models).toHaveLength(3);
  });

  it('reports usage for main without a named preset or a valid tier', async () => {
    const t = await start();
    await t.core.command('preset', 'main', t.ctx);

    expect(last(t.record)).toContain('Usage:');

    await t.core.command('preset', 'main cheap --session', t.ctx);

    expect(last(t.record)).toContain('Usage:');
    expect(t.calls.models).toStrictEqual([]);
  });

  it('switches main only, retaining the preset and its subagent mappings', async () => {
    await mkdir(join(dir, 'agents'));
    await writeFile(join(dir, 'agents', 'scout.md'), '---\nname: scout\ntier: cheap\n---\nbody');
    const t = await start();
    await t.core.command('preset', 'a', t.ctx);
    const before = await readFile(join(dir, 'preset-state.json'), 'utf8');
    t.state.thinking = 'medium';
    await t.core.command('preset', 'main mid', t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big', 'a/medium']);

    expect(t.state.thinking).toBe('medium');

    expect(t.core.entries).toHaveLength(1);

    await expect(readFile(join(dir, 'preset-state.json'), 'utf8')).resolves.toBe(before);

    const input: Record<string, unknown> = { subagent_type: 'scout' };
    await t.core.emit('tool_call', { toolName: 'Agent', input }, t.ctx);

    expect(input['model']).toBe('a/small');

    await t.core.command('preset', 'status', t.ctx);

    expect(last(t.record)).toContain('Main: a/medium, thinking medium');

    expect(last(t.record)).toContain('Configured main: strong → a/big');

    t.state.model = { provider: 'external', id: 'model' };
    await t.core.command('preset', 'status', t.ctx);

    expect(last(t.record)).toContain('Main: external/model');
  });

  it('lets pi clamp thinking and retains the branch model when the preset is unchanged', async () => {
    const t = await start();
    await t.core.command('preset', 'a --session', t.ctx);
    await t.core.command('preset', 'main cheap', t.ctx);

    expect(t.state.thinking).toBe('off');

    await t.core.emit('session_tree', {}, t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big', 'a/small']);

    expect(t.core.entries).toHaveLength(1);
  });

  it('validates main commands, resolves fresh credentials and never queues a main switch', async () => {
    const t = await start();
    await t.core.command('preset', 'main cheap', t.ctx);

    expect(last(t.record)).toBe('No preset active.');

    await t.core.command('preset', 'a --session', t.ctx);
    await t.core.command('preset', 'main nope', t.ctx);

    expect(last(t.record)).toContain('Usage:');

    t.state.idle = false;
    await t.core.command('preset', 'main cheap', t.ctx);
    t.state.idle = true;
    await t.core.emit('agent_settled', {}, t.ctx);

    expect(t.calls.models).toStrictEqual(['a/big']);

    t.authed.splice(0, 1);
    await t.core.command('preset', 'main cheap', t.ctx);

    expect(last(t.record)).toContain('No credentials');

    t.authed.push('a');
    t.known.splice(t.known.indexOf('a/small'), 1);
    await t.core.command('preset', 'main cheap', t.ctx);

    expect(last(t.record)).toContain('not registered');

    t.known.push('a/small');
    t.state.setModelOk = false;
    await t.core.command('preset', 'main cheap', t.ctx);

    expect(last(t.record)).toContain('No credentials');

    expect(t.state.model).toStrictEqual({ provider: 'a', id: 'big' });
  });

  it('works without UI and reports the CLI-selected model rather than the preset default', async () => {
    const t = await start({ hasUI: false, flags: { preset: 'a', model: 'external' } });
    t.state.model = { provider: 'external', id: 'model' };
    await t.core.command('preset', 'status', t.ctx);

    expect(last(t.record)).toContain('Main: external/model');

    await t.core.command('preset', 'main strong', t.ctx);

    expect(t.state.model).toStrictEqual({ provider: 'a', id: 'big' });
  });

  it('completes main tiers', async () => {
    const t = await start();

    await expect(t.core.completions('preset', 'main c')).resolves.toStrictEqual([
      { value: 'main cheap', label: 'main cheap' },
    ]);

    await expect(t.core.completions('preset', 'main ')).resolves.toHaveLength(3);

    await expect(t.core.completions('preset', 'main cheap ')).resolves.toBeNull();
  });
});
