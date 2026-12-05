/* oxlint-disable eslint/func-style, unicorn/no-await-expression-member -- concise test harness and assertions */
/* oxlint-disable unicorn/consistent-function-scoping -- each test uses its own deferred confirmation */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { Value } from 'typebox/value';
import { describe, expect, it } from 'vitest';

import { PlanSchema } from '../../readonly/src/plan.ts';
import { widget } from '../src/format.ts';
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

  it('protects unfinished user items from set', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.core.command('todos', 'add user task', h.ctx);
    const result = await h.call({ action: 'set', items: [{ title: 'replacement' }] });

    expect(result).toMatchObject({ isError: true, details: { items: [{ title: 'user task' }] } });
  });

  it('does not clear a list changed while confirmation is pending', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'first' }] });
    let answer: (value: boolean) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.confirm = async () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    const pending = h.core.command('todos', 'clear', h.ctx);
    await h.call({ action: 'add', items: [{ title: 'second' }] });
    answer(true);
    await pending;

    expect((await h.call({ action: 'list' })).details).toMatchObject({
      items: [{ title: 'first' }, { title: 'second' }],
    });
  });

  it('does not clear another branch after confirmation', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'first' }] });
    let answer: (value: boolean) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.confirm = async () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    const pending = h.core.command('todos', 'clear', h.ctx);
    await h.core.emit('session_tree', {}, h.ctx);
    answer(true);
    await pending;

    expect((await h.call({ action: 'list' })).details).toMatchObject({ items: [{ title: 'first' }] });
  });

  it('does not clear unfinished items without a UI', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'first' }] });
    h.ctx.hasUI = false;
    await h.core.command('todos', 'clear', h.ctx);

    expect((await h.call({ action: 'list' })).details).toMatchObject({ items: [{ title: 'first' }] });
  });

  it('uses the supplied animation frame and semantic colors', () => {
    const items = [{ id: 1, title: 'active', status: 'in_progress' as const, source: 'agent' as const }];
    const lines = widget({ items, nextId: 2 }, 8, '◒', (tone, text) => `<${tone}>${text}</${tone}>`);

    expect(lines).toStrictEqual(['<accent>☑ Todo 0/1</accent>', '<accent>◒</accent> #1 active']);
  });

  it('limits plan titles to valid todo titles', () => {
    // oxlint-disable-next-line new-cap -- TypeBox uses a capitalized API
    const valid = (title: string) => Value.Check(PlanSchema, { goal: 'goal', steps: [{ title }] });

    expect(['', '   ', 'x'.repeat(121), 'valid'].map((title) => valid(title))).toStrictEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it('shows overflow for an all-open list', () => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      title: `task ${String(index)}`,
      status: 'pending' as const,
      source: 'agent' as const,
    }));
    const lines = widget({ items, nextId: 9 }, 8, '◐', (_tone, text) => text);

    expect(lines).toHaveLength(8);
    expect(lines.at(-1)).toBe('+2 more');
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
