import { setTimeout as sleep } from 'node:timers/promises';

import { PROCESS_STATUS_EVENT } from '@devastion/pi-lib';
import { afterEach, describe, expect, it } from 'vitest';

import { GUARD_MISSING } from '../src/index.ts';
import { fakeProc, setup } from './fake-pi.ts';
import { IDLE, alive, node } from './manager-harness.ts';

/*
 * Acceptance criteria here: AC9 registration, status and events; AC10 guard handshake;
 * AC13 config warnings; AC15 exit notices; AC16 shutdown and lifecycle; AC17 ssh refusal.
 */

const NO_SSH = null;

type Harness = Awaited<ReturnType<typeof setup>>;

let current: Harness | undefined;

async function open(options: Parameters<typeof setup>[0] = {}): Promise<Harness> {
  current = await setup(options);
  return current;
}

describe('process extension', () => {
  afterEach(async () => {
    await current?.cleanup();
    current = undefined;
    await sleep(250);
  });

  it('ac9: registers the tool and /ps at load, inactive until session_start', async () => {
    const h = await open();
    const tool = h.core.tools.get('process');

    expect(tool).toMatchObject({ name: 'process', defaultActive: false });
    expect(tool?.description).toBe(
      'Run and manage background processes (dev servers, watchers). Use start with a ready check, then logs to read output. Use bash for commands that finish on their own. Everything you start is stopped when the session ends.',
    );
    expect(h.core.handlerCount('session_start')).toBe(1);
    await expect(h.core.command('ps', '', h.ctx)).resolves.toBeUndefined();
    expect(h.core.activeTools).not.toContain('process');

    await h.start();

    expect(h.core.activeTools).toContain('process');
  });

  it('ac9: shows the running count and publishes process/status/v1 on every change', async () => {
    const h = await open();
    const published: unknown[] = [];
    h.core.events.on(PROCESS_STATUS_EVENT, (payload) => {
      published.push(payload);
    });
    await h.start();
    const started = await h.run({ action: 'start', name: 'srv', command: node(IDLE) });

    expect(started).toMatchObject({ isError: false });
    expect(h.ui.statuses.get('process')).toBe('⚙ 1');
    expect(published.at(-1)).toMatchObject({ running: [{ name: 'srv' }] });

    await h.run({ action: 'stop', name: 'srv' });

    expect(h.ui.statuses.get('process')).toBeUndefined();
    expect(published.at(-1)).toStrictEqual({ running: [] });
  });

  it('ac10: without a guard answer it warns once and refuses every action', async () => {
    const h = await open({ guard: false });
    await h.start();

    expect(h.ui.notifications.filter((item) => item.message === GUARD_MISSING)).toHaveLength(1);
    expect(h.core.activeTools).not.toContain('process');

    for (const action of ['list', 'start', 'logs', 'stop']) {
      const result = await h.run({ action, name: 'x', command: 'true' });

      expect(result).toMatchObject({ isError: true });
      expect(result.content[0]?.text).toBe(GUARD_MISSING);
    }
  });

  it('ac13: reports an invalid process.json and keeps working', async () => {
    const h = await open({ config: '{"maxProcesses": 0}' });
    await h.start();

    expect(h.ui.notifications.map((item) => item.message).join('\n')).toContain('maxProcesses');

    const result = await h.run({ action: 'list' });

    expect(result.content[0]?.text).toBe('No background processes.');
  });

  it('ac17: refuses every action while ssh is active', async () => {
    const h = await open({ ssh: { path: '/srv/app' } });
    await h.start();

    expect(h.core.activeTools).not.toContain('process');

    const result = await h.run({ action: 'list' });

    expect(result).toMatchObject({ isError: true });
    expect(result.content[0]?.text).toContain('unavailable while ssh is active (/srv/app)');
  });

  it('reconciles an incorrectly reactivated tool on a malformed SSH event', async () => {
    const h = await open({ ssh: { path: '/srv/app' } });
    await h.start();
    h.core.api.setActiveTools([...h.core.activeTools, 'process']);

    expect(h.core.activeTools).toContain('process');

    h.core.events.emit('ssh/status/v1', 'garbage');
    const activeTools = [...h.core.activeTools];
    const result = await h.run({ action: 'list' });

    expect(activeTools).not.toContain('process');
    expect(result.content[0]?.text).toContain('unavailable while ssh is active (/srv/app)');
  });

  it('ac17: becomes available again when ssh disconnects', async () => {
    const h = await open();
    await h.start();
    h.core.events.emit('ssh/status/v1', { active: { path: '/x' } });

    expect(h.core.activeTools).not.toContain('process');

    h.core.events.emit('ssh/status/v1', { active: NO_SSH });

    expect(h.core.activeTools).toContain('process');
  });

  it('ac17: keeps a tool the user switched off switched off after ssh disconnects', async () => {
    const h = await open();
    await h.start();
    h.core.api.setActiveTools(h.core.activeTools.filter((name) => name !== 'process'));
    h.core.events.emit('ssh/status/v1', { active: { path: '/x' } });
    h.core.events.emit('ssh/status/v1', { active: NO_SSH });

    expect(h.core.activeTools).not.toContain('process');
  });

  it('ac17: restores the tool after ssh when ssh was already active at session start', async () => {
    const h = await open({ ssh: { path: '/srv/app' } });
    await h.start();

    expect(h.core.activeTools).not.toContain('process');

    h.core.events.emit('ssh/status/v1', { active: NO_SSH });

    expect(h.core.activeTools).toContain('process');
  });

  it('refuses cwd except on start and restart with a command', async () => {
    const h = await open();
    await h.start();
    await h.run({
      action: 'start',
      name: 'srv',
      command: node(`console.log("up"); ${IDLE}`),
      ready: { pattern: 'up' },
    });
    for (const action of ['send', 'logs', 'stop', 'list', 'restart']) {
      const result = await h.run({ action, name: 'srv', cwd: '..', input: 'x' });

      expect(result).toMatchObject({ isError: true });
      expect(result.content[0]?.text).toContain('cwd is only accepted by start');
    }
    const restarted = await h.run({
      action: 'restart',
      name: 'srv',
      cwd: '.',
      command: node(`console.log("up"); ${IDLE}`),
      ready: { pattern: 'up' },
    });

    expect(restarted).toMatchObject({ isError: false });
  });

  it('ac15: tells an idle session with a notice, an entry and a nextTurn message', async () => {
    const h = await open();
    await h.start();
    await h.run({
      action: 'start',
      name: 'crashy',
      command: node(
        'console.log("up"); setTimeout(() => { console.log("token ghp_" + "a".repeat(36)); process.exit(4); }, 700)',
      ),
      ready: { pattern: 'up' },
    });
    await sleep(1500);

    expect(h.core.entries).toStrictEqual([{ type: 'process:exit', data: { name: 'crashy', code: 4, signal: NO_SSH } }]);
    expect(h.ui.notifications.at(-1)?.message).toBe('Background process crashy exited with code 4.');
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]?.options).toStrictEqual({ deliverAs: 'nextTurn' });
    expect(h.sent[0]?.message.content).toBe(
      'Background process crashy exited with code 4.\nup\ntoken [REDACTED:github-token]',
    );
  });

  it('ac15: steers a running agent and does not notify for a stop by the agent', async () => {
    const h = await open({ idle: false });
    await h.start();
    await h.run({
      action: 'start',
      name: 'a',
      command: node('console.log("up"); setTimeout(() => process.exit(1), 700)'),
      ready: { pattern: 'up' },
    });
    await h.run({ action: 'start', name: 'b', command: node(IDLE) });
    await h.run({ action: 'stop', name: 'b' });
    await sleep(1500);

    expect(h.sent.map((item) => item.options)).toStrictEqual([{ deliverAs: 'steer' }]);
    expect(h.core.entries.map((entry) => entry.data)).toMatchObject([{ name: 'a', code: 1 }]);
  });

  it('ac16: shutdown stops every process and removes the exit handlers', async () => {
    const h = await open();
    await h.start();

    expect(h.proc.listenerCount('exit')).toBe(1);

    await h.run({ action: 'start', name: 'srv', command: node(IDLE) });
    const listed = await h.run({ action: 'list' });
    const pid = listed.content[0]?.text.split(' · ')[1] ?? '0';
    await h.core.emit('session_shutdown', { reason: 'quit' }, h.ctx);
    await sleep(300);

    expect({ alive: alive(Number(pid)) }).toStrictEqual({ alive: false });
    expect(h.proc.listenerCount('exit')).toBe(0);
    expect(h.proc.listenerCount('SIGTERM')).toBe(0);
    expect(h.ui.statuses.get('process')).toBeUndefined();
  });

  it('/ps lists, shows logs without moving the cursor, stops, and completes names', async () => {
    const h = await open();
    await h.start();
    await h.run({
      action: 'start',
      name: 'srv',
      command: node(`console.log("hello"); ${IDLE}`),
      ready: { pattern: 'hello' },
    });
    await h.core.command('ps', '', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toMatch(/^srv · \d+ · running \d+s · \. · /u);

    await h.core.command('ps', 'logs srv', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toBe('srv · running · 1 new lines\nhello');

    const again = await h.run({ action: 'logs', name: 'srv' });

    expect(again.content[0]?.text).toBe('srv · running · 0 new lines');
    await expect(h.core.completions('ps', 'stop s')).resolves.toStrictEqual([{ value: 'stop srv', label: 'srv' }]);

    await h.core.command('ps', 'stop all', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toBe('Stopped: srv');
  });

  it('/ps notes that the previous session was stopped on a non-startup session', async () => {
    const h = await open();
    await h.start('resume');
    await h.core.command('ps', '', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toBe(
      "The previous session's processes were stopped.\nNo background processes.",
    );
  });

  it('keeps the fake process object independent of the real one', () => {
    expect(fakeProc().listenerCount('exit')).toBe(0);
  });
});
