import { describe, expect, it } from 'vitest';

import { lastNotice, notifications, osc9, runAgent, startSession } from './fake-pi.ts';

const USAGE = 'notify: usage /notify mute <minutes 0-480>';

describe('/notify', () => {
  it('mutes everything for the given minutes, and unmutes with 0', async () => {
    const session = await startSession();
    const { fake, ctx } = session;
    await fake.command('notify', 'mute 10', ctx);
    await runAgent(session, 30);

    expect(notifications(fake)).toStrictEqual([]);

    await fake.command('notify', 'mute 0', ctx);
    await runAgent(session, 30);

    expect(notifications(fake)).toHaveLength(1);
  });

  it('ends a mute when its time has passed', async () => {
    const session = await startSession();
    await session.fake.command('notify', 'mute 1', session.ctx);
    session.fake.clock.advance(61_000);
    await runAgent(session, 30);

    expect(notifications(session.fake)).toHaveLength(1);
  });

  it('rejects a bad mute value', async () => {
    const { fake, ctx } = await startSession();
    await fake.command('notify', 'mute 481', ctx);
    await fake.command('notify', 'mute abc', ctx);
    await fake.command('notify', 'mute', ctx);

    expect(fake.notices.map(({ message }) => message)).toStrictEqual([USAGE, USAGE, USAGE]);
  });

  it('turns off and on for the session', async () => {
    const session = await startSession();
    const { fake, ctx } = session;
    await fake.command('notify', 'off', ctx);
    await runAgent(session, 30);

    expect(notifications(fake)).toStrictEqual([]);

    await fake.command('notify', 'on', ctx);
    await runAgent(session, 30);

    expect(notifications(fake)).toHaveLength(1);
  });

  it('sends a test notification even while focused', async () => {
    const session = await startSession();
    const { fake, ctx } = session;
    fake.report('\u001B[I');
    await runAgent(session, 30);

    expect(notifications(fake)).toStrictEqual([]);

    await fake.command('notify', 'test', ctx);

    expect(notifications(fake)).toStrictEqual([osc9('pi · auth: Test notification')]);
    expect(fake.notices.at(-1)?.message).toBe('notify: test sent');
  });

  it('does not send a test while muted', async () => {
    const { fake, ctx } = await startSession();
    await fake.command('notify', 'mute 5', ctx);
    await fake.command('notify', 'test', ctx);

    expect(notifications(fake)).toStrictEqual([]);
    expect(fake.notices.at(-1)?.message).toContain('suppressed');
  });

  it('shows the state', async () => {
    const { fake, ctx } = await startSession();
    fake.report('\u001B[O');
    await fake.command('notify', '', ctx);
    const text = lastNotice(fake);

    expect(text).toContain('terminal: osc9');
    expect(text).toContain('desktop: osascript');
    expect(text).toContain('events: done, error, waiting');
    expect(text).toContain('muted: no');
    expect(text).toContain('focus: unfocused');
  });

  it('shows the auto choice and a missing desktop binary', async () => {
    const session = await startSession({
      config: { terminal: 'auto' },
      env: { KITTY_WINDOW_ID: '1' },
      platform: 'linux',
      exec: () => ({ stdout: '', stderr: 'spawn notify-send ENOENT', code: 1 }),
    });
    await runAgent(session, 30);
    await session.fake.command('notify', '', session.ctx);
    const text = lastNotice(session.fake);

    expect(text).toContain('terminal: osc99 (auto)');
    expect(text).toContain('desktop: off (binary missing)');
  });

  it('explains the usage for an unknown subcommand', async () => {
    const { fake, ctx } = await startSession();
    await fake.command('notify', 'bogus', ctx);

    expect(fake.notices.at(-1)).toMatchObject({ type: 'warning' });
  });
});
