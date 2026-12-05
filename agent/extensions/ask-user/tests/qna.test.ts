import { afterEach, describe, expect, it, vi } from 'vitest';

import { questionsFromJson } from '../src/qna.ts';
import { assistant, result, setup } from './qna-fake-pi.ts';

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('/qna', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('validates structured questions', () => {
    expect(questionsFromJson('{"questions":["Why?"]}')).toStrictEqual(['Why?']);
    expect(() => questionsFromJson('{"questions":[""]}')).toThrow('Invalid question response');
    expect(() => questionsFromJson('{"questions":[3]}')).toThrow('Invalid question response');
    expect(() => questionsFromJson(String.raw`{"questions":["bad\u001b[31m"]}`)).toThrow('Invalid question response');
    expect(() => questionsFromJson(JSON.stringify({ questions: ['bad\nline'] }))).toThrow('Invalid question response');
  });

  it('inserts a draft without submitting and cleans up the listener', async () => {
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    h.response.resolve(result());
    await pending;

    await settle();

    expect(h.state.editor).toStrictEqual('Q: Why?\nA: ');
    expect(h.listeners.size).toStrictEqual(0);
  });

  it('cancels on Escape and rejects overlapping requests', async () => {
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    await h.pi.command('qna', '', h.ctx);

    // oxlint-disable-next-line vitest/prefer-called-times -- The conflicting prefer-called-once rule requires this form.
    expect(h.ctx.modelRegistry.streamSimple).toHaveBeenCalledOnce();
    expect(h.ctx.ui.notify).toHaveBeenCalledWith('Question extraction is already running.', 'warning');

    for (const listener of h.listeners) {
      expect(listener('\u001B')).toBeUndefined();
    }
    await pending;
    await settle();

    expect(h.ctx.ui.notify).toHaveBeenCalledWith('Question extraction cancelled.', 'error');
    expect(h.listeners.size).toStrictEqual(0);
    expect(h.state.editor).toStrictEqual('');
  });

  it('times out even if the provider ignores abort', async () => {
    vi.useFakeTimers();
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
    await settle();

    expect(h.ctx.ui.notify).toHaveBeenCalledWith('Question extraction timed out.', 'error');
    expect(h.listeners.size).toStrictEqual(0);
  });

  it('rejects malformed output without leaking provider details', async () => {
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    h.response.resolve(result('sensitive malformed text'));
    await pending;
    await settle();

    expect(h.state.editor).toStrictEqual('');
    expect(h.ctx.ui.notify).toHaveBeenCalledWith(
      'Question extraction failed; check the selected model and try again.',
      'error',
    );
  });

  it.each(['draft', 'idle', 'branch', 'session'] as const)('protects against %s changes', async (change) => {
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    if (change === 'draft') {
      h.state.editor = 'my draft';
    }
    if (change === 'idle') {
      h.state.idle = false;
    }
    if (change === 'branch') {
      h.state.leaf = 'other';
    }
    if (change === 'session') {
      h.state.session = 'other';
    }
    h.response.resolve(result());
    await pending;
    await settle();

    expect(h.state.editor).toStrictEqual(change === 'draft' ? 'my draft' : '');
    expect(h.ctx.ui.notify).toHaveBeenCalledWith(
      'Draft, session or agent state changed; questions were not inserted.',
      'warning',
    );
  });

  it('requires an idle TUI and empty editor', async () => {
    const h = setup();
    h.ctx.hasUI = false;
    await h.pi.command('qna', '', h.ctx);
    h.ctx.hasUI = true;
    h.ctx.mode = 'rpc';
    await h.pi.command('qna', '', h.ctx);
    h.ctx.mode = 'tui';
    h.state.idle = false;
    await h.pi.command('qna', '', h.ctx);
    h.state.idle = true;
    h.state.editor = 'draft';
    await h.pi.command('qna', '', h.ctx);

    expect(h.ctx.modelRegistry.streamSimple).not.toHaveBeenCalled();
    expect(h.state.editor).toStrictEqual('draft');
  });

  it('does not fall back when the newest assistant response is incomplete', async () => {
    const h = setup();
    h.state.branch = [assistant('stop'), assistant('aborted')];
    await h.pi.command('qna', '', h.ctx);

    expect(h.ctx.modelRegistry.streamSimple).not.toHaveBeenCalled();
    expect(h.ctx.ui.notify).toHaveBeenCalledWith('No completed assistant response found.', 'warning');
  });

  it('returns promptly and invalidates on submitted input before the provider finishes', async () => {
    const h = setup();
    await h.pi.command('qna', '', h.ctx);

    expect(h.listeners.size).toStrictEqual(1);

    await h.pi.emit('input', { text: 'next message', source: 'interactive' }, h.ctx);
    h.response.resolve(result());
    await settle();

    expect(h.state.editor).toStrictEqual('');
    expect(h.listeners.size).toStrictEqual(0);
    expect(h.ctx.ui.notify).not.toHaveBeenCalled();
  });

  it('invalidates when the user types even if the draft is later cleared', async () => {
    const h = setup();
    await h.pi.command('qna', '', h.ctx);
    for (const listener of h.listeners) {
      expect(listener('x')).toBeUndefined();
    }
    h.response.resolve(result());
    await settle();

    expect(h.state.editor).toStrictEqual('');
    expect(h.listeners.size).toStrictEqual(0);
  });

  it('rejects control characters in model output before insertion', async () => {
    const h = setup();
    await h.pi.command('qna', '', h.ctx);
    h.response.resolve(result(JSON.stringify({ questions: ['bad\u001B[31m'] })));
    await settle();

    expect(h.state.editor).toStrictEqual('');
    expect(h.ctx.ui.notify).toHaveBeenCalledWith(
      'Question extraction failed; check the selected model and try again.',
      'error',
    );
  });

  it('does not notify the old context after a session switch, even after Escape', async () => {
    const h = setup();
    await h.pi.command('qna', '', h.ctx);
    for (const listener of h.listeners) {
      listener('\u001B');
    }
    await h.pi.emit('session_before_switch', {}, h.ctx);
    await settle();

    expect(h.ctx.ui.notify).not.toHaveBeenCalled();
    expect(h.listeners.size).toStrictEqual(0);
  });

  it('cancels on session tree changes', async () => {
    const h = setup();
    const pending = h.pi.command('qna', '', h.ctx);
    await h.pi.emit('session_tree', {}, h.ctx);
    await pending;
    await settle();

    expect(h.listeners.size).toStrictEqual(0);
    expect(h.state.editor).toStrictEqual('');
  });
});
