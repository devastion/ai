import { describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import type { ConfigResult } from '../src/config.ts';
import {
  createFakePi,
  FOCUS_DISABLE,
  FOCUS_ENABLE,
  lastNotice,
  notifications,
  runAgent,
  startSession,
} from './fake-pi.ts';

const SECOND = 1000;

describe('desktop channel', () => {
  it('disables the desktop channel for the session when the binary is missing', async () => {
    const session = await startSession({
      platform: 'linux',
      exec: () => ({ stdout: '', stderr: 'spawn notify-send ENOENT', code: 1 }),
    });
    const { fake } = session;
    await runAgent(session, 30);
    fake.clock.advance(60 * SECOND);
    await runAgent(session, 30);

    expect(fake.exec.mock.calls.map(([command]) => command)).toStrictEqual(['notify-send']);
    expect(notifications(fake)).toHaveLength(2);
  });

  it('falls back to osascript when terminal-notifier is missing', async () => {
    const session = await startSession({
      platform: 'darwin',
      env: { TERM_PROGRAM: 'ghostty' },
      exec: (command) =>
        command === 'terminal-notifier'
          ? { stdout: '', stderr: 'spawn terminal-notifier ENOENT', code: 1 }
          : { stdout: '', stderr: '', code: 0 },
    });
    const { fake } = session;
    await runAgent(session, 30);
    fake.clock.advance(60 * SECOND);
    await runAgent(session, 30);

    expect(fake.exec.mock.calls.map(([command]) => command)).toStrictEqual([
      'terminal-notifier',
      'osascript',
      'osascript',
    ]);
  });

  it('does not run a desktop command over SSH', async () => {
    const session = await startSession({ env: { SSH_CONNECTION: '1 2 3 4' } });
    await runAgent(session, 30);

    expect(session.fake.exec).not.toHaveBeenCalled();
    expect(notifications(session.fake)).toHaveLength(1);
  });

  it('survives a throwing exec', async () => {
    const session = await startSession({
      exec: () => {
        throw new Error('boom');
      },
    });
    await runAgent(session, 30);

    expect(notifications(session.fake)).toHaveLength(1);
  });
});

describe('focus', () => {
  it('enables focus reporting in regular mode and suppresses while focused', async () => {
    const session = await startSession();
    const { fake } = session;

    expect(fake.written).toStrictEqual([FOCUS_ENABLE]);

    fake.report('\u001B[I');
    await runAgent(session, 30);

    expect(notifications(fake)).toStrictEqual([]);

    fake.report('\u001B[O');
    await runAgent(session, 30);

    expect(notifications(fake)).toHaveLength(1);
  });

  it('consumes focus reports and passes other input on', async () => {
    const { fake } = await startSession();
    const [listener] = [...fake.inputListeners];

    expect(listener?.('\u001B[I')).toStrictEqual({ consume: true });
    expect(listener?.('a')).toStrictEqual({});
  });

  it('leaves focus unknown in fullscreen mode and does not enable the mode itself', async () => {
    const session = await startSession({}, { tuiMode: 'fullscreen' });

    expect(session.fake.written).toStrictEqual([]);

    await runAgent(session, 30);

    expect(notifications(session.fake)).toHaveLength(1);
  });

  it('skips focus tracking when onlyWhenUnfocused is off', async () => {
    const { fake } = await startSession({ config: { onlyWhenUnfocused: false } });

    expect(fake.written).toStrictEqual([]);
    expect(fake.inputListeners.size).toBe(0);
  });
});

describe('lifecycle', () => {
  it('does not attach or warn when shutdown overtakes config loading', async () => {
    let complete!: (result: ConfigResult) => void;
    const fake = createFakePi({
      loadConfig: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    });
    const ctx = fake.context();
    const start = fake.emit('session_start', {}, ctx);
    await fake.emit('session_shutdown', {}, ctx);
    complete({ config: defaultConfig(), warnings: ['stale warning'] });
    await start;

    expect(fake.notices).toStrictEqual([]);
    expect([fake.widgets.size, fake.inputListeners.size, fake.written.length]).toStrictEqual([0, 0, 0]);
  });

  it('keeps the newest start when config loads finish out of order', async () => {
    const pending: Array<(result: ConfigResult) => void> = [];
    const fake = createFakePi({
      loadConfig: () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    });
    const ctx = fake.context();
    const first = fake.emit('session_start', {}, ctx);
    const second = fake.emit('session_start', {}, ctx);
    pending[1]!({ config: defaultConfig(), warnings: ['new'] });
    await second;
    pending[0]!({ config: { ...defaultConfig(), onlyWhenUnfocused: false }, warnings: ['old'] });
    await first;

    expect(fake.notices.map((notice) => notice.message)).toStrictEqual(['new']);
    expect([fake.widgets.size, fake.inputListeners.size]).toStrictEqual([1, 1]);

    await fake.emit('session_shutdown', {}, ctx);

    expect([fake.widgets.size, fake.inputListeners.size]).toStrictEqual([0, 0]);
  });

  it('invalidates an outstanding TUI start when a non-TUI session starts', async () => {
    let complete!: (result: ConfigResult) => void;
    const fake = createFakePi({
      loadConfig: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    });
    const start = fake.emit('session_start', {}, fake.context());
    await fake.emit('session_start', {}, fake.context({ mode: 'print' }));
    complete({ config: defaultConfig(), warnings: ['stale'] });
    await start;

    expect([fake.widgets.size, fake.inputListeners.size, fake.notices.length]).toStrictEqual([0, 0, 0]);
  });

  it('identifies enabled subagent-done as not wired in status', async () => {
    const config = defaultConfig();
    const { fake, ctx } = await startSession({ config: { events: { ...config.events, 'subagent-done': true } } });
    await fake.command('notify', '', ctx);

    expect(lastNotice(fake)).toContain('subagent-done (not wired)');
  });

  it('does not list disabled subagent-done in status', async () => {
    const { fake, ctx } = await startSession();
    await fake.command('notify', '', ctx);

    expect(lastNotice(fake)).not.toContain('subagent-done');
  });

  it('clears a pending waiting timer and focus reporting on shutdown', async () => {
    const { fake, ctx } = await startSession();
    await fake.emit('ui_prompt_start', { kind: 'confirm', title: 'x' }, ctx);

    expect(fake.clock.pending()).toBe(1);

    await fake.emit('session_shutdown', { reason: 'quit' }, ctx);

    expect(fake.clock.pending()).toBe(0);
    expect(fake.written.at(-1)).toBe(FOCUS_DISABLE);
    expect([fake.inputListeners.size, fake.widgets.size]).toStrictEqual([0, 0]);

    fake.clock.advance(10 * SECOND);
    await fake.idle();

    expect(notifications(fake)).toStrictEqual([]);
  });

  it('does nothing outside the TUI', async () => {
    const session = await startSession({}, { mode: 'print' });
    const { fake, ctx } = session;

    expect(fake.widgets.size).toBe(0);
    expect(fake.inputListeners.size).toBe(0);

    await fake.emit('ui_prompt_start', { kind: 'confirm', title: 'x' }, ctx);

    expect(fake.clock.pending()).toBe(0);

    await runAgent(session, 30);

    expect(fake.written).toStrictEqual([]);
    expect(fake.exec).not.toHaveBeenCalled();
  });

  it('warns about config problems on session start', async () => {
    const { fake } = await startSession({ warnings: ['notify: "terminal" must be one of x'] });

    expect(fake.notices).toStrictEqual([{ message: 'notify: "terminal" must be one of x', type: 'warning' }]);
  });

  it('registers one handler for each event it uses', () => {
    const fake = createFakePi();
    const events = [
      'session_start',
      'session_shutdown',
      'agent_start',
      'agent_settled',
      'ui_prompt_start',
      'ui_prompt_end',
    ];

    expect(events.map((name) => fake.handlerCount(name))).toStrictEqual(events.map(() => 1));
  });
});
