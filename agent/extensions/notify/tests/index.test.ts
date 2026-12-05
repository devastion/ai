import { describe, expect, it } from 'vitest';

import { assistantEntry, notifications, osc9, runAgent, startSession } from './fake-pi.ts';

const SECOND = 1000;

describe('run notifications', () => {
  it('sends one done notification for a qualifying run', async () => {
    const session = await startSession({}, { branch: [assistantEntry('Refactored X.\nMore')] });
    const { fake } = session;
    await runAgent(session, 30);

    expect(notifications(fake)).toStrictEqual([osc9('pi · auth: Done in 30s Refactored X.')]);
    expect(fake.exec.mock.calls.map(([command]) => command)).toStrictEqual(['osascript']);
    expect(fake.fetch).not.toHaveBeenCalled();
  });

  it('stays quiet for a short run', async () => {
    const session = await startSession();
    await runAgent(session, 8);

    expect(notifications(session.fake)).toStrictEqual([]);
  });

  it('reports a failed run when the last assistant message ended in error', async () => {
    const session = await startSession({}, { branch: [assistantEntry('boom', 'error')] });
    await runAgent(session, 20);

    expect(notifications(session.fake)).toStrictEqual([osc9('pi · auth: Failed after 20s')]);
  });

  it('keeps aborted runs off by default', async () => {
    const session = await startSession();
    await runAgent(session, 20, true);

    expect(notifications(session.fake)).toStrictEqual([]);
  });

  it('sends aborted runs when enabled', async () => {
    const events = { done: true, aborted: true, error: true, waiting: true, 'subagent-done': false };
    const session = await startSession({ config: { events } });
    await runAgent(session, 20, true);

    expect(notifications(session.fake)).toStrictEqual([osc9('pi · auth: Stopped after 20s')]);
  });

  it('rate-limits the same kind', async () => {
    const session = await startSession({ config: { rateLimitSec: 60 } });
    await runAgent(session, 20);
    await runAgent(session, 20);

    expect(notifications(session.fake)).toHaveLength(1);
  });

  it('pushes the event line only, with the token from the environment', async () => {
    const session = await startSession(
      {
        config: { ntfy: { url: 'https://ntfy.sh/t', includeSummary: false } },
        env: { NOTIFY_NTFY_TOKEN: 'tok' },
      },
      { branch: [assistantEntry('secret code text')] },
    );
    await runAgent(session, 20);
    const [call] = session.fake.fetch.mock.calls;

    expect(call?.[0]).toBe('https://ntfy.sh/t');
    expect(call?.[1]).toMatchObject({
      body: 'Done in 20s',
      headers: { Authorization: 'Bearer tok', Tags: 'done' },
    });
  });

  it('wraps the terminal sequence in tmux', async () => {
    const session = await startSession({ env: { TMUX: '/tmp/tmux-1/default,1,0' } });
    await runAgent(session, 20);

    expect(session.fake.written.slice(1)).toStrictEqual([
      '\u001BPtmux;\u001B\u001B]9;pi · auth: Done in 20s\u0007\u001B\\',
    ]);
  });
});

describe('waiting', () => {
  it('sends nothing when the dialog is answered within the delay', async () => {
    const { fake, ctx } = await startSession();
    await fake.emit('ui_prompt_start', { kind: 'confirm', title: 'Run it?' }, ctx);
    fake.clock.advance(SECOND);
    await fake.emit('ui_prompt_end', { kind: 'confirm', title: 'Run it?' }, ctx);
    fake.clock.advance(10 * SECOND);
    await fake.idle();

    expect(notifications(fake)).toStrictEqual([]);
    expect(fake.clock.pending()).toBe(0);
  });

  it('sends one waiting notification when the dialog stays open', async () => {
    const { fake, ctx } = await startSession();
    await fake.emit('ui_prompt_start', { kind: 'confirm', title: 'guard\nmore' }, ctx);
    fake.clock.advance(3 * SECOND);
    await fake.idle();

    expect(notifications(fake)).toStrictEqual([osc9('pi · auth: Waiting for you: guard')]);
  });

  it('pushes a generic label, not the dialog title', async () => {
    const { fake, ctx } = await startSession({
      config: { ntfy: { url: 'https://ntfy.sh/t', includeSummary: false } },
    });
    await fake.emit('ui_prompt_start', { kind: 'confirm', title: 'rm -rf /' }, ctx);
    fake.clock.advance(3 * SECOND);
    await fake.idle();

    expect(fake.fetch.mock.calls[0]?.[1]).toMatchObject({ body: 'Waiting for you: a confirmation' });
  });

  it('labels a dialog without a title by its kind', async () => {
    const { fake, ctx } = await startSession();
    await fake.emit('ui_prompt_start', { kind: 'select' }, ctx);
    fake.clock.advance(3 * SECOND);
    await fake.idle();

    expect(notifications(fake)).toStrictEqual([osc9('pi · auth: Waiting for you: a choice')]);
  });

  it('honours a configured delay', async () => {
    const { fake, ctx } = await startSession({ config: { promptDelayMs: 500 } });
    await fake.emit('ui_prompt_start', { kind: 'input', title: 'Name?' }, ctx);
    fake.clock.advance(499);

    expect(fake.clock.pending()).toBe(1);

    fake.clock.advance(1);
    await fake.idle();

    expect(notifications(fake)).toHaveLength(1);
  });
});
