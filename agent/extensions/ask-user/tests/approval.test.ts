/* oxlint-disable require-await, typescript/require-await, max-lines -- existing async prompt coverage stays together */
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { executeExperimentalApprovalForTests } from '../src/approval.ts';
import { registerAskUserInternal } from '../src/index.ts';
import { CallQueue } from '../src/queue.ts';
import { createContext, createFakePi, createFakeUi, KEYS } from './fake-pi.ts';

const params = { action: 'Delete a file', target: '/tmp/example' };
function setup(mode = 'tui') {
  const pi = createFakePi();
  const queue = new CallQueue();
  registerAskUserInternal(pi.api, queue);
  const ui = createFakeUi();
  const ctx = createContext(ui, { mode });
  return {
    pi,
    ui,
    ctx,
    run: (value: unknown = params, signal?: AbortSignal) =>
      executeExperimentalApprovalForTests(
        ctx as unknown as ExtensionToolContext,
        value as typeof params,
        signal,
        queue,
      ),
  };
}

describe('experimental internal request_approval prompt', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('requires safe bounded descriptions', async () => {
    const { run, pi } = setup();

    expect(pi.tool('request_approval').defaultActive).toStrictEqual(false);

    for (const action of ['', ' ', 'x\ny', 'x\u202Ey', 'x\u0000y', 'x'.repeat(501)]) {
      await expect(run({ ...params, action })).rejects.toThrow('request_approval:');
    }

    await expect(run({ action: 'x' })).rejects.toThrow('request_approval:');
  });

  it('requires an explicit TUI choice and binds the result', async () => {
    const { run, ui } = setup();
    const pending = run();
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    const [dialog] = ui.dialogs;

    expect(dialog?.component.render(80).join('\n')).toContain(String.raw`Action: "Delete\u0020a\u0020file"`);
    expect(dialog?.component.render(80).join('\n')).toContain('Target: "/tmp/example"');
    expect(dialog?.options).toMatchObject({ overlay: false });

    dialog?.press(KEYS.enter, KEYS.down, KEYS.enter);
    const result = await pending;

    expect(result.details).toStrictEqual({ status: 'approved', ...params });
    expect(result.structuredContent).toStrictEqual(result.details);
    expect(result.content[0]?.text).toContain('not enforced');
  });

  it('requires the selected approval to render before confirmation', async () => {
    const { run, ui } = setup();
    const pending = run();
    const settled = vi.fn<() => void>();
    // oxlint-disable-next-line promise/prefer-await-to-then -- observe settlement without blocking input
    void pending.then(settled);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    const [dialog] = ui.dialogs;
    dialog?.pressBatch(KEYS.down, KEYS.enter);
    await Promise.resolve();

    expect(settled).not.toHaveBeenCalled();
    expect(dialog?.component.render(80).join('\n')).toContain('> Approve once');

    dialog?.pressBatch(KEYS.enter);

    await expect(pending).resolves.toMatchObject({ details: { status: 'approved' } });
  });

  it('shows whitespace and backslashes unambiguously in TUI and RPC', async () => {
    const value = { action: '  a\u00A0\\b ', target: 'x  ' };
    const tui = setup();
    const pending = tui.run(value);
    await vi.waitFor(() => {
      expect(tui.ui.dialogs).toHaveLength(1);
    });
    const lines = tui.ui.dialogs[0]?.component.render(80).join('\n');

    expect(lines).toContain(String.raw`Action: "\u0020\u0020a\u00a0\\b\u0020"`);
    expect(lines).toContain(String.raw`Target: "x\u0020\u0020"`);

    tui.ui.dialogs[0]?.press(KEYS.escape);
    await pending;
    const rpc = setup('rpc');
    await rpc.run(value);

    expect(rpc.ui.selects[0]?.title).toContain(String.raw`Action: "\u0020\u0020a\u00a0\\b\u0020"`);
    expect(rpc.ui.selects[0]?.title).toContain(String.raw`Target: "x\u0020\u0020"`);
  });

  it('declines or cancels explicitly', async () => {
    for (const [keys, status] of [
      [[KEYS.up, KEYS.enter], 'declined'],
      [[KEYS.escape], 'cancelled'],
    ] as const) {
      const { run, ui } = setup();
      const pending = run();
      await vi.waitFor(() => {
        expect(ui.dialogs).toHaveLength(1);
      });
      ui.dialogs[0]?.press(...keys);

      await expect(pending).resolves.toMatchObject({ details: { status } });
    }
  });

  it('uses decline as the first RPC choice and handles failures', async () => {
    const { run, ui, ctx } = setup('rpc');
    ui.selectAnswers.push('Decline', 'Approve once', undefined);

    await expect(run()).resolves.toMatchObject({ details: { status: 'declined' } });
    expect(ui.selects[0]?.options).toStrictEqual(['Decline', 'Approve once']);
    await expect(run()).resolves.toMatchObject({ details: { status: 'approved' } });
    await expect(run()).resolves.toMatchObject({ details: { status: 'cancelled' } });

    ctx.ui.select = async () => {
      throw new Error('failed');
    };

    await expect(run()).resolves.toMatchObject({ details: { status: 'unavailable' } });
  });

  it('handles unavailable UI and either abort signal', async () => {
    const { run, ctx, ui } = setup();
    ctx.hasUI = false;

    await expect(run()).resolves.toMatchObject({ details: { status: 'unavailable' } });

    ctx.hasUI = true;
    const controller = new AbortController();
    const pending = run(params, controller.signal);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    controller.abort();
    ui.dialogs[0]?.press(KEYS.down, KEYS.enter);

    await expect(pending).resolves.toMatchObject({ details: { status: 'cancelled' } });

    const contextSignal = new AbortController();
    ctx.signal = contextSignal.signal;
    contextSignal.abort();

    await expect(run()).resolves.toMatchObject({ details: { status: 'cancelled' } });
  });

  it('times out and ignores late approval', async () => {
    vi.useFakeTimers();
    const { run, ui } = setup();
    const pending = run();
    await vi.advanceTimersByTimeAsync(600_000);
    ui.dialogs[0]?.press(KEYS.down, KEYS.enter);

    await expect(pending).resolves.toMatchObject({ details: { status: 'timeout' } });
  });

  it('fails closed until the complete description fits and is rendered', async () => {
    const { run, ui } = setup();
    ui.terminal.columns = 20;
    ui.terminal.rows = 6;
    const pending = run({ action: '界'.repeat(30), target: 'x'.repeat(80) });
    const settled = vi.fn<() => void>();
    // oxlint-disable-next-line promise/prefer-await-to-then -- observe settlement without blocking the dialog
    void pending.then(settled);
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    const [dialog] = ui.dialogs;

    expect(dialog?.component.render(20).join('\n')).toContain('Screen too small');

    dialog?.press(KEYS.down, KEYS.enter);
    await Promise.resolve();

    expect(settled).not.toHaveBeenCalled();

    ui.terminal.columns = 100;
    ui.terminal.rows = 5;
    dialog?.press(KEYS.enter);

    expect(dialog?.component.render(100).join('\n')).toContain('Screen too small');
    expect(settled).not.toHaveBeenCalled();

    ui.terminal.rows = 24;
    dialog?.press(KEYS.enter);
    const lines = dialog?.component.render(100).join('\n');

    expect(lines).toContain('界'.repeat(30));
    expect(lines).toContain('x'.repeat(80));

    dialog?.press(KEYS.enter);
    const result = await pending;

    expect(result.details['status']).toBe('approved');
  });

  it('cancels a queued call promptly without opening it', async () => {
    const { run, ui } = setup();
    const first = run();
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    const controller = new AbortController();
    const second = run(params, controller.signal);
    controller.abort();
    const cancelled = await second;

    expect(cancelled.details['status']).toBe('cancelled');

    ui.dialogs[0]?.press(KEYS.escape);
    await first;
    const third = run();
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(2);
    });
    ui.dialogs[1]?.press(KEYS.escape);
    await third;

    expect(ui.dialogs).toHaveLength(2);
  });

  it('times out from invocation while queued and retains the queue until UI cleanup', async () => {
    vi.useFakeTimers();
    const { run, ctx } = setup('rpc');
    let release: ((value: string | undefined) => void) | undefined;
    let calls = 0;
    ctx.ui.select = async () => {
      calls += 1;
      return new Promise<string | undefined>((resolve) => {
        release = resolve;
      });
    };
    const first = run();
    await vi.advanceTimersByTimeAsync(1);
    const second = run();
    await vi.advanceTimersByTimeAsync(600_000);
    const one = await first;
    const two = await second;

    expect(one.details['status']).toBe('timeout');
    expect(two.details['status']).toBe('timeout');
    expect(calls).toBe(1);

    const third = run();
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toBe(1);

    release?.('Approve once');
    await vi.advanceTimersByTimeAsync(0);

    expect(calls).toBe(2);

    release?.('Decline');

    await expect(third).resolves.toMatchObject({ details: { status: 'declined' } });
  });

  it('shares the queue and releases it after a failed prompt', async () => {
    const { pi, run, ui, ctx } = setup();
    const first = run();
    const ask = pi
      .tool()
      .execute(
        'id',
        { questions: [{ header: 'A', question: 'Choose?', options: [{ label: 'a' }, { label: 'b' }] }] },
        undefined,
        undefined,
        ctx,
      );
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(1);
    });
    ui.dialogs[0]?.press(KEYS.escape);
    await first;
    await vi.waitFor(() => {
      expect(ui.dialogs).toHaveLength(2);
    });
    ui.dialogs[1]?.press(KEYS.escape);

    await expect(ask).resolves.toMatchObject({ details: { status: 'cancelled' } });

    ctx.ui.custom = async () => {
      throw new Error('failed');
    };

    await expect(run()).resolves.toMatchObject({ details: { status: 'unavailable' } });
    await expect(run()).resolves.toMatchObject({ details: { status: 'unavailable' } });
  });
});
