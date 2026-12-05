import { describe, expect, it, vi } from 'vitest';

import { createFakePi, lastNotice, notifications, osc9, runAgent, startSession } from './fake-pi.ts';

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
    expect(lastNotice(fake)).toContain('terminal: write attempted');
    expect(lastNotice(fake)).toContain('desktop: command succeeded');
    expect(lastNotice(fake)).toContain('ntfy: off');
  });

  it('reports disabled channels without claiming delivery', async () => {
    const { fake, ctx } = await startSession({ config: { terminal: 'off', desktop: 'off' } });
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('terminal: off');
    expect(lastNotice(fake)).toContain('desktop: off');
    expect(lastNotice(fake)).toContain('ntfy: off');
  });

  it('reports desktop failure and ntfy rejection without exposing secrets', async () => {
    const { fake, ctx } = await startSession({
      config: { ntfy: { url: 'https://example.com/secret-topic', includeSummary: false } },
      env: { NOTIFY_NTFY_TOKEN: 'secret-token' },
      exec: () => ({ stdout: '', stderr: 'secret-output', code: 2 }),
    });
    fake.fetch.mockResolvedValue(new Response('secret-response', { status: 403 }));
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('desktop: command failed (nonzero exit)');
    expect(lastNotice(fake)).toContain('ntfy: server rejected (HTTP 403)');
    expect(lastNotice(fake)).not.toContain('secret');
    expect(fake.fetch.mock.calls[1]).toBeUndefined();
  });

  it('reports accepted and failed ntfy requests without claiming delivery', async () => {
    const { fake, ctx } = await startSession({
      config: { ntfy: { url: 'https://example.com/topic', includeSummary: false } },
    });
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('server accepted (HTTP 200; delivery not verified)');

    fake.fetch.mockRejectedValue(new Error('secret'));
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('request failed (network error or timeout)');
    expect(lastNotice(fake)).not.toContain('secret');
  });

  it('keeps ordinary channel failures silent', async () => {
    const session = await startSession({
      config: { ntfy: { url: 'https://example.com/topic', includeSummary: false } },
      exec: () => ({ stdout: '', stderr: 'failure', code: 1 }),
    });
    session.fake.fetch.mockResolvedValue(new Response('', { status: 500 }));
    await runAgent(session, 30);

    expect(session.fake.notices).toStrictEqual([]);
    expect(session.fake.fetch.mock.calls[1]).toBeUndefined();
  });

  it('does not dispatch a test after shutdown with stale configuration', async () => {
    const { fake, ctx } = await startSession({
      config: { ntfy: { url: 'https://example.com/topic', includeSummary: false } },
    });
    await fake.emit('session_shutdown', {}, ctx);
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('inactive');
    expect(fake.fetch.mock.calls).toStrictEqual([]);
    expect(fake.exec.mock.calls).toStrictEqual([]);
    expect(notifications(fake)).toStrictEqual([]);
  });

  it('reports an uncaptured terminal rather than claiming a write', async () => {
    const fake = createFakePi();
    const ctx = fake.context();
    vi.spyOn(ctx.ui, 'setWidget').mockImplementation(() => {
      // Simulate a widget factory that has not yet been called.
    });
    await fake.emit('session_start', {}, ctx);
    await fake.command('notify', 'test', ctx);

    expect(lastNotice(fake)).toContain('terminal: unavailable');
    expect(notifications(fake)).toStrictEqual([]);
  });

  it('does not follow ntfy redirects or report them as accepted', async () => {
    const { fake, ctx } = await startSession({
      config: { ntfy: { url: 'https://example.com/topic', includeSummary: false } },
    });
    fake.fetch.mockResolvedValue(
      new Response(null, { status: 302, headers: { Location: 'https://example.com/other' } }),
    );
    await fake.command('notify', 'test', ctx);

    expect(fake.fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', redirect: 'manual' });
    expect(lastNotice(fake)).toContain('server rejected (HTTP 302)');
    expect(fake.fetch.mock.calls[1]).toBeUndefined();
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
