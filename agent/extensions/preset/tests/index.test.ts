/* oxlint-disable require-await, no-empty-function, explicit-function-return-type -- test doubles mirror pi's async, callback-heavy types */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PRESET_CHANGED_EVENT, PRESET_REQUEST_EVENT } from '@devastion/pi-lib';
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
    const state = { idle: setup.idle ?? true, branch: setup.branch ?? [] };
    const registry = fakeRegistry(ALL_MODELS, setup.authed ?? ['a', 'b']);
    Object.assign(core.api, {
      setModel: async (model: string) => {
        calls.models.push(model);
        return (setup.authed ?? ['a', 'b']).includes(model.split('/')[0] ?? '');
      },
      setThinkingLevel: (level: string) => {
        calls.thinking.push(level);
      },
      getThinkingLevel: () => 'high',
      getFlag: (name: string) => setup.flags?.[name],
      registerShortcut: () => {},
      appendEntry: (type: string, data: unknown) => {
        core.entries.push({ type, data });
        state.branch.push({ type: 'custom', customType: type, data });
      },
    });
    const ctx = {
      cwd: dir,
      hasUI: true,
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
    return { core, ctx, record, calls, state };
  }

  it('applies a preset, saves the default, records the entry and publishes the tier map', async () => {
    const t = await start();
    const events: unknown[] = [];
    t.core.events.on(PRESET_CHANGED_EVENT, (payload) => {
      events.push(payload);
    });
    await t.core.command('preset', 'a', t.ctx);
    expect(t.calls).toMatchObject({ models: ['a/big'], thinking: ['high'] });
    expect(t.record.statuses.get('preset')).toBe('a');
    expect(t.core.entries).toStrictEqual([{ type: 'preset:state', data: { name: 'a' } }]);
    await expect(readFile(join(dir, 'preset-state.json'), 'utf8')).resolves.toBe('{"name":"a"}\n');
    expect(events).toHaveLength(1);
    t.core.events.emit(PRESET_REQUEST_EVENT, {});
    expect(events[1]).toMatchObject({ name: 'a', main: { provider: 'a', model: 'big' } });
  });

  it('does not save the default with --session', async () => {
    const t = await start();
    await t.core.command('preset', 'a --session', t.ctx);
    expect(t.calls.models).toStrictEqual(['a/big']);
    await expect(readFile(join(dir, 'preset-state.json'), 'utf8')).rejects.toThrow(/ENOENT/u);
  });

  it('changes nothing and names the provider without credentials', async () => {
    const t = await start({ authed: ['b'] });
    await t.core.command('preset', 'a', t.ctx);
    expect(last(t.record)).toBe('No credentials for a; run /login a or set its API key.');
    expect(t.calls.models).toStrictEqual([]);
    expect([...t.record.statuses.keys()]).toStrictEqual([]);
  });

  it('declines when the user answers no to the confirmation', async () => {
    const t = await start({ confirm: false });
    await t.core.command('preset', 'b', t.ctx);
    expect(t.calls.confirms).toStrictEqual(['b']);
    expect(t.calls.models).toStrictEqual([]);
  });

  it('starts with the saved default and prefers the branch of a resumed session', async () => {
    await writeFile(join(dir, 'preset-state.json'), '{"name":"a"}\n');
    const fromFile = await start();
    expect(fromFile.calls.models).toStrictEqual(['a/big']);
    const resumed = await start({ branch: [{ type: 'custom', customType: 'preset:state', data: { name: 'b' } }] });
    expect(resumed.calls.models).toStrictEqual(['b/big']);
    expect(resumed.calls.confirms).toStrictEqual([]);
  });

  it('applies --preset and leaves the main model alone when --model is given', async () => {
    const t = await start({ flags: { preset: 'a', model: 'x' } });
    expect(t.calls.models).toStrictEqual([]);
    expect(t.record.statuses.get('preset')).toBe('a');
  });

  it('re-applies the preset of the branch on session_tree', async () => {
    const t = await start();
    await t.core.command('preset', 'a', t.ctx);
    await t.core.command('preset', 'b', t.ctx);
    t.state.branch.splice(1);
    await t.core.emit('session_tree', {}, t.ctx);
    expect(t.calls.models.at(-1)).toBe('a/big');
    expect(t.record.statuses.get('preset')).toBe('a');
  });

  it('queues a preset while the agent runs and applies it when it settles', async () => {
    const t = await start({ idle: false });
    await t.core.command('preset', 'a', t.ctx);
    expect(last(t.record)).toBe('Preset a applies when this run ends');
    expect(t.calls.models).toStrictEqual([]);
    t.state.idle = true;
    await t.core.emit('agent_settled', {}, t.ctx);
    expect(t.calls.models).toStrictEqual(['a/big']);
  });

  it('adds the preset instructions to the system prompt', async () => {
    const t = await start();
    await t.core.command('preset', 'a', t.ctx);
    await expect(t.core.emit('before_agent_start', { systemPrompt: 'base' }, t.ctx)).resolves.toStrictEqual({
      systemPrompt: 'base\n\nPrefer short answers.',
    });
  });

  it('sets the model of an Agent call from the agent file tier, and keeps the caller model', async () => {
    await mkdir(join(dir, 'agents'));
    await writeFile(join(dir, 'agents', 'scout.md'), '---\nname: scout\ntier: cheap\n---\nbody');
    const t = await start();
    await t.core.command('preset', 'a', t.ctx);
    const input: Record<string, unknown> = { subagent_type: 'scout' };
    await t.core.emit('tool_call', { toolName: 'Agent', input }, t.ctx);
    expect(input['model']).toBe('a/small');
    const own: Record<string, unknown> = { subagent_type: 'scout', model: 'x/y' };
    await t.core.emit('tool_call', { toolName: 'Agent', input: own }, t.ctx);
    expect(own['model']).toBe('x/y');
    const other: Record<string, unknown> = { subagent_type: 'scout' };
    await t.core.emit('tool_call', { toolName: 'bash', input: other }, t.ctx);
    expect(other).toStrictEqual({ subagent_type: 'scout' });
  });

  it('warns once for an invalid preset file and still starts', async () => {
    await writeFile(join(dir, 'presets.json'), '{ nope');
    const t = await start();
    expect(t.record.notifications.filter((n) => n.type === 'warning')).toHaveLength(1);
  });
});
