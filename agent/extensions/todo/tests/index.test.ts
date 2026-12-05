/* oxlint-disable eslint/func-style, eslint/max-lines, unicorn/no-await-expression-member -- concise test harness and assertions */
/* oxlint-disable unicorn/consistent-function-scoping -- each test uses its own deferred confirmation */
import { createFakePiCore, createUiRecord, recordingUi } from '@devastion/pi-lib/testing';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { Value } from 'typebox/value';
import { describe, expect, it } from 'vitest';

import { PlanSchema } from '../../readonly/src/plan.ts';
import { list, widget } from '../src/format.ts';
import { createTodo } from '../src/index.ts';
import { restore } from '../src/restore.ts';
import type { TodoState } from '../src/state.ts';

type Tool = {
  name: string;
  execute: (
    id: string,
    args: unknown,
    signal: AbortSignal | undefined,
    update: undefined,
    ctx: unknown,
  ) => Promise<{ details: { state: TodoState }; content: Array<{ type: string; text?: string }>; isError?: boolean }>;
  renderResult: (result: unknown, options: { expanded: boolean }) => { render: (width: number) => string[] };
};
function harness() {
  const core = createFakePiCore<Tool>();
  const ui = createUiRecord();
  const branch: unknown[] = [];
  const append = core.api.appendEntry.bind(core.api);
  core.api.appendEntry = (type, data) => {
    append(type, data);
    branch.push({ type: 'custom', customType: type, data });
  };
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
      select: (_title: string, _options: string[], _opts?: { signal: AbortSignal }): Promise<string | undefined> =>
        Promise.resolve('Append'),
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
  it('accepts a fresh context for a reentrant read but rejects a nested mutation', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    const append = h.core.api.appendEntry.bind(h.core.api);
    let nested: Promise<void> | undefined;
    h.core.api.appendEntry = (type, data) => {
      append(type, data);
      void h.core.command('todos', '', { ...h.ctx });
      nested = h.core.command('todos', 'add nested', { ...h.ctx });
    };
    await h.core.command('todos', 'add outer', h.ctx);
    await nested;

    expect(h.ui.notifications.some((entry) => entry.message.includes('already in progress'))).toStrictEqual(true);
    expect(h.messages).toHaveLength(1);
    expect((await h.call({ action: 'list' })).details.state.items.map((item) => item.title)).toStrictEqual(['outer']);
  });

  it('rechecks the active branch after status publication before command and plan confirmation', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    const root = session.appendCustomEntry('root', {});
    const a = session.appendCustomEntry('todo:state', { items: [], nextId: 1 });
    session.branch(root);
    const b = session.appendCustomEntry('todo:state', { items: [], nextId: 1 });
    session.branch(a);
    Object.assign(h.ctx.sessionManager, {
      getBranch: () => session.getBranch(),
      getEntries: () => session.getEntries(),
    });
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
    };
    await h.core.emit('session_start', {}, h.ctx);
    h.core.events.on('todo/status/v1', () => {
      session.branch(b);
    });
    await h.core.command('todos', 'add outer', h.ctx);

    expect(h.messages).toHaveLength(0);
    expect((await h.call({ action: 'list' })).details.state.items).toHaveLength(0);

    session.branch(a);
    await h.core.emit('session_tree', {}, h.ctx);
    session.branch(a);
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'plan' }], pending });

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);
    expect((await h.call({ action: 'list' })).details.state.items).toHaveLength(0);
  });

  it('preserves a pending plan picker after a failed append on the same branch', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'add', items: [{ title: 'existing' }] });
    let answer: (choice: string) => void = () => {
      throw new Error('picker not opened');
    };
    h.ctx.ui.select = () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      });
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'plan' }], pending });
    await Promise.resolve();
    const append = h.core.api.appendEntry.bind(h.core.api);
    h.core.api.appendEntry = () => {
      throw new Error('failed');
    };
    await h.core.command('todos', 'add failed', h.ctx);
    h.core.api.appendEntry = append;
    answer('Append');

    await expect(Promise.all(pending)).resolves.toStrictEqual([true]);
    expect((await h.call({ action: 'list' })).details.state.items.map((item) => item.title)).toStrictEqual([
      'existing',
      'plan',
    ]);
  });

  it('reconciles divergent branches when append records, switches and throws', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    const root = session.appendCustomEntry('root', {});
    const a = session.appendCustomEntry('todo:state', {
      items: [{ id: 1, title: 'A', status: 'pending', source: 'agent' }],
      nextId: 2,
    });
    session.branch(root);
    const b = session.appendCustomEntry('todo:state', {
      items: [{ id: 1, title: 'B', status: 'pending', source: 'agent' }],
      nextId: 2,
    });
    session.branch(a);
    Object.assign(h.ctx.sessionManager, {
      getBranch: () => session.getBranch(),
      getEntries: () => session.getEntries(),
    });
    await h.core.emit('session_start', {}, h.ctx);
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
      session.branch(b);
      throw new Error('listener');
    };
    const result = await h.call({ action: 'add', items: [{ title: 'added on A' }] });

    expect(result.isError).toBeUndefined();
    expect((await h.call({ action: 'list' })).details.state.items[0]?.title).toBe('B');
    expect(
      session
        .getEntries()
        .some(
          (entry) =>
            entry.type === 'custom' &&
            entry.customType === 'todo:state' &&
            JSON.stringify(entry.data).includes('added on A'),
        ),
    ).toStrictEqual(true);
  });

  it('restores the new branch if append switches before throwing without recording', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    const root = session.appendCustomEntry('root', {});
    const a = session.appendCustomEntry('todo:state', {
      items: [{ id: 1, title: 'A', status: 'pending', source: 'agent' }],
      nextId: 2,
    });
    session.branch(root);
    const b = session.appendCustomEntry('todo:state', {
      items: [{ id: 1, title: 'B', status: 'pending', source: 'agent' }],
      nextId: 2,
    });
    session.branch(a);
    Object.assign(h.ctx.sessionManager, {
      getBranch: () => session.getBranch(),
      getEntries: () => session.getEntries(),
    });
    await h.core.emit('session_start', {}, h.ctx);
    h.core.api.appendEntry = () => {
      session.branch(b);
      throw new Error('before record');
    };
    const result = await h.call({ action: 'add', items: [{ title: 'lost' }] });

    expect(result.isError).toStrictEqual(true);
    expect(result.details.state.items[0]?.title).toBe('B');
    expect((await h.call({ action: 'list' })).details.state.items[0]?.title).toBe('B');
  });

  it('does not publish or confirm mutations on a different active branch', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    const root = session.appendCustomEntry('root', {});
    const a = session.appendCustomEntry('todo:state', { items: [], nextId: 1 });
    session.branch(root);
    const b = session.appendCustomEntry('todo:state', { items: [], nextId: 1 });
    session.branch(a);
    Object.assign(h.ctx.sessionManager, {
      getBranch: () => session.getBranch(),
      getEntries: () => session.getEntries(),
    });
    await h.core.emit('session_start', {}, h.ctx);
    let events = 0;
    let widgets = 0;
    h.ctx.ui.setWidget = () => {
      widgets += 1;
    };
    h.core.events.on('todo/status/v1', () => {
      events += 1;
    });
    h.core.events.on('metrics/event/v1', () => {
      events += 1;
    });
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
      session.branch(b);
    };
    await h.core.command('todos', 'add on A', h.ctx);

    expect(events).toBe(0);
    expect(widgets).toBe(0);
    expect(h.messages).toHaveLength(0);
    expect((await h.call({ action: 'list' })).details.state.items).toHaveLength(0);

    session.branch(a);
    await h.core.emit('session_tree', {}, h.ctx);
    events = 0;
    widgets = 0;
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'plan on A' }], pending });

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);
    expect(events).toBe(0);
    expect(widgets).toBe(0);
    expect((await h.call({ action: 'list' })).details.state.items).toHaveLength(0);

    session.branch(a);
    await h.core.emit('session_tree', {}, h.ctx);
    events = 0;
    widgets = 0;
    const result = await h.call({ action: 'add', items: [{ title: 'tool on A' }] });

    expect(result.content[0]?.text).toContain('different branch');
    expect(result.details.state.items).toHaveLength(0);
    expect(events).toBe(0);
    expect(widgets).toBe(0);
  });

  it('does not mutate when the tool signal is already aborted', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    const controller = new AbortController();
    controller.abort();
    let events = 0;
    h.core.events.on('todo/status/v1', () => {
      events += 1;
    });
    h.core.events.on('metrics/event/v1', () => {
      events += 1;
    });
    const result = await h.core.tools
      .get('todo')!
      .execute('1', { action: 'add', items: [{ title: 'cancelled' }] }, controller.signal, undefined, h.ctx);

    expect(result.isError).toStrictEqual(true);
    expect(h.core.entries).toHaveLength(0);
    expect(events).toBe(0);
    expect((await h.call({ action: 'list' })).details.state.items).toHaveLength(0);
  });

  it('ignores delayed list and mutation results after a newer custom commit on real branches', async () => {
    const session = SessionManager.inMemory();
    const h = harness();
    h.ctx.sessionManager.getBranch = () => session.getBranch();
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
    };
    await h.core.emit('session_start', {}, h.ctx);
    const mutation = await h.call({ action: 'add', items: [{ title: 'first' }] });
    const listing = await h.call({ action: 'list' });
    const fork = session.getLeafId()!;
    await h.core.command('todos', 'add later', h.ctx);
    for (const result of [listing, mutation]) {
      session.appendMessage({
        role: 'toolResult',
        toolCallId: 'late',
        toolName: 'todo',
        content: [],
        details: result.details,
        isError: false,
        timestamp: 1,
      });
    }
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
      items: [{ title: 'first' }, { title: 'later' }],
    });

    session.branch(fork);
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'first' }] });
  });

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
    h.branch.splice(-2);
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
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

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
      items: [{ source: 'user' }, { source: 'plan', verify: 'test' }],
    });
  });

  it('rejects the entire approval when a step after a valid step is malformed', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    const pending: unknown[] = [];
    h.core.events.emit('plan-mode/approved/v1', {
      steps: [{ title: 'valid' }, { title: 'invalid', verify: 1 }],
      pending,
    });
    await Promise.resolve();

    expect(pending).toStrictEqual([]);
    expect((await h.call({ action: 'list' })).details.state.items).toStrictEqual([]);
  });

  it('defers seeding even without a usable pending array or signal', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    h.core.events.emit('plan-mode/approved/v1', {
      goal: 1,
      steps: [{ title: 'new', files: false }],
      pending: false,
      signal: {},
    });

    expect(h.core.entries).toHaveLength(0);

    await Promise.resolve();

    expect((await h.call({ action: 'list' })).details.state.items).toMatchObject([{ title: 'new', source: 'plan' }]);
  });

  it('waits for plan confirmation and rejects stale branch results', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'existing' }] });
    let answer: (value: string | undefined) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.select = async () =>
      new Promise<string | undefined>((resolve) => {
        answer = resolve;
      });
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { goal: 'goal', steps: [{ title: 'new' }], pending });

    expect(pending).toHaveLength(1);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'existing' }] });

    await h.core.emit('session_tree', {}, h.ctx);
    answer('Replace');

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'existing' }] });
  });

  it('awaits append selection before appending plan steps', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'existing' }] });
    let answer: (value: string | undefined) => void = () => {
      throw new Error('confirmation not requested');
    };
    // oxlint-disable-next-line eslint/require-await -- the fake exposes its pending promise
    h.ctx.ui.select = async () =>
      new Promise<string | undefined>((resolve) => {
        answer = resolve;
      });
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { goal: 'goal', steps: [{ title: 'new', verify: 'test' }], pending });
    await Promise.resolve();
    answer('Append');

    await expect(Promise.all(pending)).resolves.toStrictEqual([true]);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
      items: [{ title: 'existing' }, { title: 'new', source: 'plan', verify: 'test' }],
    });
  });

  it('offers append, replace and cancel, and treats dismissal as cancellation', async () => {
    for (const choice of ['Append', 'Replace', 'Cancel', undefined]) {
      const h = harness();
      await h.core.emit('session_start', {}, h.ctx);
      await h.call({ action: 'set', items: [{ title: 'old' }] });
      let offered: string[] = [];
      h.ctx.ui.select = async (_title, options) => {
        offered = options;
        await Promise.resolve();
        return choice;
      };
      const pending: Array<Promise<boolean>> = [];
      h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'new' }], pending });

      expect(pending).toHaveLength(1);

      await expect(Promise.all(pending)).resolves.toStrictEqual([choice === 'Append' || choice === 'Replace']);

      expect(offered).toStrictEqual(['Append', 'Replace', 'Cancel']);

      let expected = ['old'];
      if (choice === 'Append') {
        expected = ['old', 'new'];
      }
      if (choice === 'Replace') {
        expected = ['new'];
      }

      expect(
        ((await h.call({ action: 'list' })).details.state as { items: Array<{ title: string }> }).items.map(
          (item) => item.title,
        ),
      ).toStrictEqual(expected);
    }
  });

  it('appends headlessly, replaces finished lists, and preserves IDs and links', async () => {
    const h = harness();
    h.branch.push({
      type: 'custom',
      customType: 'todo:state',
      data: {
        items: [{ id: 4, title: 'old', status: 'pending', source: 'agent' }],
        nextId: 5,
        link: { repo: 'repo', issue: 1 },
      },
    });
    await h.core.emit('session_start', {}, h.ctx);
    h.ctx.hasUI = false;
    let pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'new' }], pending });

    await expect(Promise.all(pending)).resolves.toStrictEqual([true]);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
      items: [{ id: 4 }, { id: 5 }],
      nextId: 6,
      link: { repo: 'repo', issue: 1 },
    });

    await h.call({ action: 'update', id: 4, status: 'done' });
    await h.call({ action: 'update', id: 5, status: 'done' });
    pending = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'replacement' }], pending });

    await expect(Promise.all(pending)).resolves.toStrictEqual([true]);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
      items: [{ id: 6, title: 'replacement' }],
      nextId: 7,
      link: { repo: 'repo', issue: 1 },
    });
  });

  it('rejects overflow and shutdown while approval is pending', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({
      action: 'set',
      items: Array.from({ length: 50 }, (_, index) => ({ title: `item ${String(index)}` })),
    });
    h.ctx.hasUI = false;
    let pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'overflow' }], pending });

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect(h.ui.notifications.at(-1)?.message).toContain('at most 50');

    expect(((await h.call({ action: 'list' })).details.state as { items: unknown[] }).items).toHaveLength(50);

    h.ctx.hasUI = true;
    let answer: (choice: string | undefined) => void = () => {
      throw new Error('selection not requested');
    };
    h.ctx.ui.select = () =>
      new Promise<string | undefined>((resolve) => {
        answer = resolve;
      });
    pending = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'late' }], pending });
    await Promise.resolve();
    await h.core.emit('session_shutdown', {}, h.ctx);
    answer('Replace');

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect(((await h.call({ action: 'list' })).details.state as { items: unknown[] }).items).toHaveLength(50);
  });

  it('aborts an unanswered selector on shutdown and uses a fresh signal on restart', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'old' }] });
    let pickerSignal: AbortSignal | undefined;
    h.ctx.ui.select = (_title, _options, options) => {
      pickerSignal = options?.signal;
      if (!pickerSignal) {
        throw new Error('missing signal');
      }
      return new Promise<string | undefined>((resolve) => {
        pickerSignal!.addEventListener(
          'abort',
          () => {
            // oxlint-disable-next-line unicorn/no-useless-undefined -- dismissal has no selection
            resolve(undefined);
          },
          { once: true },
        );
      });
    };
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'new' }], pending });
    await Promise.resolve();

    expect(pickerSignal?.aborted).toStrictEqual(false);

    await h.core.emit('session_shutdown', {}, h.ctx);

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect(pickerSignal?.aborted).toStrictEqual(true);
    expect(h.core.entries).toHaveLength(1);
    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'old' }] });

    await h.core.emit('session_start', {}, h.ctx);
    h.ctx.ui.select = (_title, _options, options) => {
      pickerSignal = options?.signal;
      return Promise.resolve('Append');
    };
    const next: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'fresh' }], pending: next });

    await expect(Promise.all(next)).resolves.toStrictEqual([true]);

    expect(pickerSignal?.aborted).toStrictEqual(false);
    expect(h.core.entries).toHaveLength(2);
  });

  it('never commits when a selector returns a choice after abort', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'old' }] });
    let answer: (choice: string) => void = () => {
      throw new Error('selection not requested');
    };
    h.ctx.ui.select = () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      });
    const controller = new AbortController();
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'new' }], pending, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    answer('Replace');

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'old' }] });
  });

  it('does not open a stale picker or accept approvals after shutdown', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'old' }] });
    let selections = 0;
    h.ctx.ui.select = () => {
      selections += 1;
      return Promise.resolve('Append');
    };
    const pending: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'new' }], pending });
    const change = h.call({ action: 'add', items: [{ title: 'intervening' }] });
    await change;

    await expect(Promise.all(pending)).resolves.toStrictEqual([false]);

    expect(selections).toBe(0);

    await h.core.emit('session_shutdown', {}, h.ctx);
    const later: Array<Promise<boolean>> = [];
    h.core.events.emit('plan-mode/approved/v1', { steps: [{ title: 'late' }], pending: later });

    expect(later).toHaveLength(0);

    expect(selections).toBe(0);
  });

  it('reconciles an append that records then throws and rejects reentrant mutations', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    h.ctx.sessionManager.getBranch = () => session.getBranch();
    await h.core.emit('session_start', {}, h.ctx);
    let nested: Promise<{ isError?: boolean }> | undefined;
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
      nested = h.call({ action: 'add', items: [{ title: 'nested' }] });
      throw new Error('listener failed');
    };
    const result = await h.call({ action: 'add', items: [{ title: 'outer' }] });

    expect(result.isError).toBeUndefined();
    await expect(nested).resolves.toMatchObject({ isError: true });
    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'outer' }] });

    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'outer' }] });
  });

  it('follows a branch switched synchronously during append', async () => {
    const h = harness();
    const session = SessionManager.inMemory();
    const base = session.appendCustomEntry('todo:state', { items: [], nextId: 1 });
    h.ctx.sessionManager.getBranch = () => session.getBranch();
    await h.core.emit('session_start', {}, h.ctx);
    h.core.api.appendEntry = (type, data) => {
      session.appendCustomEntry(type, data);
      session.branch(base);
    };
    const result = await h.call({ action: 'add', items: [{ title: 'other branch' }] });

    expect(result.isError).toBeUndefined();
    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [] });
  });

  it('keeps live state and emits no change when appendEntry fails', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'old' }] });
    let events = 0;
    h.core.events.on('todo/status/v1', () => {
      events += 1;
    });
    h.core.api.appendEntry = () => {
      throw new Error('disk failed');
    };
    await h.core.command('todos', 'add new', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toContain('disk failed');

    expect(events).toBe(0);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'old' }], nextId: 2 });
  });

  it('preserves persistence and publication ordering for tools and commands', async () => {
    const h = harness();
    const order: string[] = [];
    h.core.events.on('todo/status/v1', () => {
      order.push(`status:${String(h.core.entries.length)}`);
    });
    h.core.events.on('metrics/event/v1', () => {
      order.push(`metric:${String(h.core.entries.length)}`);
    });
    await h.core.emit('session_start', {}, h.ctx);

    expect(order).toStrictEqual(['status:0']);

    order.length = 0;
    const result = await h.call({ action: 'add', items: [{ title: 'tool' }] });

    expect(result.details.state).toMatchObject({ items: [{ title: 'tool' }] });

    expect(h.core.entries).toHaveLength(1);

    expect(order).toStrictEqual(['status:1', 'metric:1']);

    order.length = 0;
    await h.core.command('todos', 'add user', h.ctx);

    expect(h.core.entries).toHaveLength(2);

    expect(order).toStrictEqual(['status:2', 'metric:2']);
  });

  it('protects unfinished user items from set', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.core.command('todos', 'add user task', h.ctx);
    const result = await h.call({ action: 'set', items: [{ title: 'replacement' }] });

    expect(result).toMatchObject({ isError: true, details: { state: { items: [{ title: 'user task' }] } } });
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

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({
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

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'first' }] });
  });

  it('does not clear unfinished items without a UI', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    await h.call({ action: 'set', items: [{ title: 'first' }] });
    h.ctx.hasUI = false;
    await h.core.command('todos', 'clear', h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toMatchObject({ items: [{ title: 'first' }] });
  });

  it('shows multiline verification only in the full list', () => {
    const state = {
      items: [
        { id: 1, title: 'task', status: 'pending' as const, source: 'plan' as const, verify: 'first\nsecond' },
        { id: 2, title: 'blank', status: 'pending' as const, source: 'plan' as const, verify: '  ' },
      ],
      nextId: 3,
    };

    expect(list(state)).toStrictEqual('[ ] #1 task\n  verify: first\n  verify: second\n[ ] #2 blank');

    expect(widget(state, 8, '◐', (_tone, text) => text).join('\n')).not.toContain('verify');
  });

  it('shows verification in tool, command, and compaction output but not collapsed results', async () => {
    const h = harness();
    await h.core.emit('session_start', {}, h.ctx);
    const result = await h.call({ action: 'set', items: [{ title: 'task', verify: 'first\nsecond' }] });

    expect(result.content[0]?.text).toContain('  verify: first\n  verify: second');

    const tool = h.core.tools.get('todo')!;

    expect(tool.renderResult(result, { expanded: false }).render(100).join('\n')).not.toContain('verify');

    expect(tool.renderResult(result, { expanded: true }).render(100).join('\n')).toContain('verify: first');

    await h.core.command('todos', '', h.ctx);

    expect(h.ui.notifications.at(-1)?.message).toContain('  verify: first\n  verify: second');

    await h.core.emit('session_compact', {}, h.ctx);

    expect(JSON.stringify(h.messages)).toContain('verify: first');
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

  it('recovers mixed real session branches at startup, tree navigation, and compaction', async () => {
    const session = SessionManager.inMemory();
    const h = harness();
    h.ctx.sessionManager.getBranch = () => session.getBranch();
    const initial = { items: [{ id: 1, title: 'initial', status: 'pending', source: 'agent' }], nextId: 2 };
    const custom = { items: [{ id: 2, title: 'user', status: 'pending', source: 'user' }], nextId: 3 };
    const listed = { items: [{ id: 3, title: 'listed', status: 'pending', source: 'agent' }], nextId: 4 };
    const result = (details: typeof initial, isError = false, toolName = 'todo') =>
      session.appendMessage({
        role: 'toolResult',
        toolCallId: 'call',
        toolName,
        content: [],
        details,
        isError,
        timestamp: 1,
      });

    result(initial);
    const fork = session.appendCustomEntry('todo:state', custom);
    result(initial, true);
    session.appendCustomEntry('todo:state', { items: [], nextId: 0 });
    result(initial, false, 'other');
    await h.core.emit('session_start', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toStrictEqual(custom);

    const customBranch = session.getLeafId()!;
    // A list tool result carries the same state-shaped details as a mutation result.
    result(listed);
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toStrictEqual(listed);

    session.appendCompaction('summary', fork, 100);
    await h.core.emit('session_compact', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toStrictEqual(listed);

    expect(h.messages.some((message) => JSON.stringify(message).includes('listed'))).toStrictEqual(true);

    session.branch(fork);
    result(initial);
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toStrictEqual(initial);

    session.branch(customBranch);
    await h.core.emit('session_tree', {}, h.ctx);

    expect((await h.call({ action: 'list' })).details.state).toStrictEqual(custom);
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
