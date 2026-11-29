/* oxlint-disable typescript/explicit-function-return-type, eslint/func-style, unicorn/no-await-expression-member -- concise test harness and assertions */
/* oxlint-disable unicorn/consistent-function-scoping -- each test uses its own deferred confirmation */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createTodo } from '../src/index.ts';
import { restore } from '../src/restore.ts';

type Tool = {
  name: string;
  execute: (
    id: string,
    args: unknown,
    signal: undefined,
    update: undefined,
    ctx: unknown,
  ) => Promise<{ details: unknown; isError?: boolean }>;
};
function harness() {
  const core = createFakePiCore<Tool>();
  const ui = createUiRecord();
  const branch: unknown[] = [];
  const messages: unknown[] = [];
  core.api.sendMessage = (message) => {
    messages.push(message);
  };
  const ctx = {
    hasUI: true,
    sessionManager: { getBranch: () => branch },
    ui: {
      ...recordingUi(ui),
      setWidget: (_key: string, _lines: unknown) => {
        /* boundary fake */
      },
      confirm: async () => {
        await Promise.resolve();
        return false;
      },
    },
  };
  createTodo(core.api);
  const call = async (args: unknown) => {
    const result = await core.tools.get('todo')!.execute('1', args, undefined, undefined, ctx);
    branch.push({ type: 'message', message: { role: 'toolResult', toolName: 'todo', ...result } });
    return result;
  };
  return { core, ui, branch, ctx, call, messages };
}

describe('todo runtime', () => {
  it('registers, persists, restores branch history and reminds only once', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.core.emit('before_agent_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'first' }, { title: 'second' }] });
    await h.call({ action: 'update', id: 1, status: 'in_progress' });
    await expect(h.call({ action: 'update', id: 2, status: 'in_progress' })).resolves.toMatchObject({ isError: true });
    const event = { entries: [], outcome: 'completed' };
    await expect(h.core.emit('agent_before_settle', event, h.ctx)).resolves.toMatchObject({ continue: true });
    await expect(h.core.emit('agent_before_settle', event, h.ctx)).resolves.toBeUndefined();
    await h.call({ action: 'update', id: 1, status: 'done' });
    h.branch.splice(-1);
    await h.core.emit('session_tree', {}, h.ctx);
    expect((await h.call({ action: 'list' })).details).toMatchObject({
      items: [{ status: 'in_progress' }, { status: 'pending' }],
    });
  });

  it('adds user todos and seeds approved plans', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.core.command('todos', 'add user task', h.ctx);
    expect(h.messages).toHaveLength(1);
    h.core.events.emit('plan-mode/approved/v1', { goal: 'goal', steps: [{ title: 'plan step', verify: 'test' }] });
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    expect((await h.call({ action: 'list' })).details).toMatchObject({
      items: [{ source: 'user' }, { source: 'plan', verify: 'test' }],
    });
  });

  it('waits for plan confirmation and rejects stale branch results', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'existing' }] });
    let answer: (value: boolean) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.confirm = async () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { goal: 'goal', steps: [{ title: 'new' }], pending });
    expect(pending).toHaveLength(1);
    expect((await h.call({ action: 'list' })).details).toMatchObject({ items: [{ title: 'existing' }] });
    await h.core.emit('session_tree', {}, h.ctx);
    answer(true);
    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);
    expect((await h.call({ action: 'list' })).details).toMatchObject({ items: [{ title: 'existing' }] });
  });

  it('awaits a no answer before appending plan steps', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'existing' }] });
    let answer: (value: boolean) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.confirm = async () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { goal: 'goal', steps: [{ title: 'new', verify: 'test' }], pending });
    answer(false);
    await expect(Promise.all(pending)).resolves.toStrictEqual([true]);
    expect((await h.call({ action: 'list' })).details).toMatchObject({
      items: [{ title: 'existing' }, { title: 'new', source: 'plan', verify: 'test' }],
    });
  });

  it('restores latest valid entry and ignores failed tool results', () => {
    expect(
      restore([
        { type: 'custom', customType: 'todo:state', data: { items: [], nextId: 4 } },
        {
          type: 'message',
          message: { role: 'toolResult', toolName: 'todo', isError: true, details: { items: [], nextId: 9 } },
        },
      ]).nextId,
    ).toBe(4);
  });
});
