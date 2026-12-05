/* oxlint-disable eslint/max-lines, eslint/complexity -- the runtime registers related session handlers over shared state */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { emitMetric, isRecord } from '@devastion/pi-lib';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import { Type } from 'typebox';

import { list } from './format.ts';
import { restore } from './restore.ts';
import { applyAction, emptyState } from './state.ts';
import type { Action, TodoState } from './state.ts';
import { createTodoUi } from './ui.ts';

/* oxlint-disable new-cap, unicorn/max-nested-calls -- TypeBox uses capitalized nested builders */
const schema = Type.Object({
  action: Type.Union([
    Type.Literal('set'),
    Type.Literal('add'),
    Type.Literal('update'),
    Type.Literal('remove'),
    Type.Literal('list'),
  ]),
  items: Type.Optional(
    Type.Array(Type.Object({ title: Type.String(), verify: Type.Optional(Type.String()) })),
  ),
  id: Type.Optional(Type.Number()),
  status: Type.Optional(
    Type.Union([
      Type.Literal('pending'),
      Type.Literal('in_progress'),
      Type.Literal('done'),
      Type.Literal('blocked'),
      Type.Literal('cancelled'),
    ]),
  ),
  title: Type.Optional(Type.String()),
  note: Type.Optional(Type.String()),
});
/* oxlint-enable new-cap, unicorn/max-nested-calls */
type Config = { remindOnSettle: boolean; widgetLines: number; hideAfterDoneSec: number };
const MIN_WIDGET_LINES = 2;
const defaults: Config = {
  remindOnSettle: true,
  widgetLines: 8,
  hideAfterDoneSec: 30,
};

export function createTodo(pi: ExtensionAPI): void {
  let state: TodoState = emptyState();
  let ctx: ExtensionContext | undefined;
  let config = defaults;
  let enabled = true;
  let sessionActive = false;
  let sessionController = new AbortController();
  const ui = createTodoUi();
  let committing = false;
  let branchVersion = 0;
  let reminded = false;
  let startIds = new Set<number>();
  function unfinished(): TodoState['items'] {
    return state.items.filter((item) => item.status !== 'done' && item.status !== 'cancelled');
  }
  function publish(action: string, status?: string): void {
    if (!ctx) {
      return;
    }
    const done = state.items.filter((item) => item.status === 'done').length;
    const open = unfinished();
    const active = state.items.find((item) => item.status === 'in_progress');
    ui.publish(ctx, state, enabled, config.widgetLines, config.hideAfterDoneSec);
    pi.events.emit('todo/status/v1', {
      total: state.items.length,
      done,
      open: open.length,
      ...(active ? { inProgress: { id: active.id, title: active.title } } : {}),
    });
    if (action !== 'restore') {
      emitMetric(pi.events, 'todo', 'change', {
        action,
        ...(status === undefined ? {} : { status }),
        total: state.items.length,
        done,
      });
    }
  }
  function commit(next: TodoState, action: string, status?: string): boolean {
    if (committing) {
      throw new Error('Todo mutation already in progress.');
    }
    const context = ctx;
    if (!context) {
      throw new Error('Todo session is unavailable.');
    }
    const version = branchVersion;
    const manager = context.sessionManager;
    const originalBranch = manager.getBranch();
    const entries =
      typeof manager.getEntries === 'function' ? manager.getEntries() : manager.getBranch();
    const before = new Set(entries);
    function isNewEntry(entry: (typeof entries)[number]): boolean {
      return (
        !before.has(entry) &&
        entry.type === 'custom' &&
        entry.customType === 'todo:state' &&
        entry.data === next
      );
    }
    function currentBranch(): ReturnType<typeof manager.getBranch> {
      return (ctx?.sessionManager ?? manager).getBranch();
    }
    function isActive(branch: ReturnType<typeof manager.getBranch>): boolean {
      return (
        ctx?.sessionManager === manager &&
        version === branchVersion &&
        branch.some((entry) => isNewEntry(entry))
      );
    }
    committing = true;
    try {
      let appendError: unknown;
      let failed = false;
      try {
        pi.appendEntry('todo:state', next);
      } catch (error) {
        failed = true;
        appendError = error;
      }
      const branch = currentBranch();
      let active = isActive(branch);
      const unchanged =
        ctx?.sessionManager === manager &&
        version === branchVersion &&
        branch.length === originalBranch.length &&
        branch.every((entry, index) => entry === originalBranch[index]);
      if (active) {
        state = next;
      } else if (!unchanged) {
        state = restore(branch);
        ui.advance();
      }
      if (failed) {
        const all =
          typeof manager.getEntries === 'function' ? manager.getEntries() : manager.getBranch();
        if (!all.some((entry) => isNewEntry(entry))) {
          throw appendError;
        }
      }
      if (active) {
        try {
          ui.reveal();
          publish(action, status);
        } catch (error) {
          // oxlint-disable-next-line eslint/no-console -- a committed mutation must not be reported as failed
          console.error('todo: committed but publication failed', error);
        }
        const after = currentBranch();
        active = isActive(after);
        if (!active) {
          state = restore(after);
          ui.advance();
        }
      }
      return active;
    } finally {
      committing = false;
    }
  }
  function message(content: string): void {
    pi.sendMessage({ customType: 'todo', content, display: true }, { deliverAs: 'nextTurn' });
  }
  function follow(context: ExtensionContext): void {
    branchVersion += 1;
    ui.advance();
    ctx = context;
    state = restore(context.sessionManager.getBranch());
    ui.reveal();
    publish('restore');
  }
  pi.on('session_start', async (_event, context) => {
    sessionController.abort();
    const controller = new AbortController();
    sessionController = controller;
    sessionActive = false;
    try {
      const path = join(getAgentDir(), 'todo.json');
      const text = await readFile(path, 'utf8');
      const raw: unknown = JSON.parse(text);
      if (isRecord(raw)) {
        config = {
          remindOnSettle: typeof raw['remindOnSettle'] === 'boolean' ? raw['remindOnSettle'] : true,
          widgetLines:
            typeof raw['widgetLines'] === 'number' &&
            Number.isInteger(raw['widgetLines']) &&
            raw['widgetLines'] >= MIN_WIDGET_LINES
              ? raw['widgetLines']
              : defaults.widgetLines,
          hideAfterDoneSec:
            typeof raw['hideAfterDoneSec'] === 'number' && raw['hideAfterDoneSec'] >= 0
              ? raw['hideAfterDoneSec']
              : defaults.hideAfterDoneSec,
        };
      }
    } catch {
      config = defaults;
    }
    if (controller.signal.aborted) {
      return;
    }
    enabled = true;
    sessionActive = true;
    follow(context);
  });
  pi.on('session_tree', (_event, context) => {
    follow(context);
  });
  pi.on('session_compact', (_event, context) => {
    follow(context);
    if (unfinished().length > 0) {
      message(`Current todo list:\n${list(state)}`);
    }
  });
  pi.on('session_shutdown', () => {
    sessionActive = false;
    sessionController.abort();
    ui.shutdown(ctx);
  });
  pi.on('before_agent_start', () => {
    reminded = false;
    startIds = new Set(state.items.map((item) => item.id));
  });
  pi.on('agent_before_settle', (event) => {
    if (!config.remindOnSettle || reminded || event.outcome === 'aborted') {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- consistent return type
      return undefined;
    }
    const open = state.items.filter(
      (item) =>
        (item.status === 'pending' || item.status === 'in_progress') &&
        (item.source !== 'user' || startIds.has(item.id)),
    );
    if (open.length === 0) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- consistent return type
      return undefined;
    }
    reminded = true;
    return {
      continue: true,
      entries: [
        ...event.entries,
        {
          type: 'custom_message',
          customType: 'todo',
          content: `These todo items are still open: ${open.map((item) => `#${String(item.id)} ${item.title}`).join(', ')}. Finish them, mark them blocked or cancelled with a note, or ask the user.`,
          display: true,
        },
      ],
    };
  });
  pi.registerTool({
    name: 'todo',
    label: 'Todo',
    description:
      "Track a task list for multi-step work. Use set at the start, keep exactly one item in_progress, and update each item as soon as it's done. Skip it for tasks with fewer than 3 steps.",
    promptGuidelines: [
      'Create the list before starting work with 3 or more steps.',
      'Mark an item in_progress before working on it and done immediately after verifying it.',
      'Use blocked with a note instead of silently skipping.',
      'Never mark an item done without verifying it when it has a verify field.',
      'Set cannot replace unfinished user or approved-plan items, including blocked items; use add or update. Individual remove is allowed.',
    ],
    parameters: schema,
    // oxlint-disable-next-line eslint/max-params, eslint/require-await, typescript/require-await -- pi defines this async tool signature
    execute: async (_id, args, signal, _update, context) => {
      ctx = context;
      try {
        let action: Action;
        if (args.action === 'set' || args.action === 'add') {
          if (!args.items) {
            throw new Error('items is required.');
          }
          action = { action: args.action, items: args.items };
        } else if (args.action === 'update') {
          if (args.id === undefined) {
            throw new Error('id is required.');
          }
          action = {
            action: 'update',
            id: args.id,
            ...(args.status === undefined ? {} : { status: args.status }),
            ...(args.title === undefined ? {} : { title: args.title }),
            ...(args.note === undefined ? {} : { note: args.note }),
          };
        } else if (args.action === 'remove') {
          if (args.id === undefined) {
            throw new Error('id is required.');
          }
          action = { action: 'remove', id: args.id };
        } else {
          action = { action: 'list' };
        }
        const next = applyAction(state, action);
        if (action.action !== 'list') {
          if (signal?.aborted === true) {
            throw new Error('Todo mutation aborted.');
          }
          if (
            !commit(next, action.action, action.action === 'update' ? action.status : undefined)
          ) {
            return {
              content: [{ type: 'text', text: 'Todo mutation committed on a different branch.' }],
              details: { state: structuredClone(state) },
            };
          }
        }
        const change =
          action.action === 'update'
            ? `#${String(action.id)} → ${action.status ?? 'updated'}`
            : action.action;
        return {
          content: [{ type: 'text', text: `${change}\n${list(next)}` }],
          details: { state: structuredClone(next) },
        };
      } catch (error) {
        return {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          details: { state: structuredClone(state) },
          isError: true,
        };
      }
    },
    renderResult: (result, options) => {
      const [text] = result.content;
      const value = text?.type === 'text' ? text.text : '';
      return new Text(options.expanded ? value : (value.split('\n')[0] ?? ''), 0, 0);
    },
  });
  pi.registerCommand('todos', {
    description: 'Show or manage session todos',
    handler: async (args, context) => {
      ctx = context;
      const [cmd = '', ...rest] = args.trim().split(/\s+/u);
      const value = rest.join(' ');
      try {
        if (!cmd) {
          context.ui.notify(list(state), 'info');
          return;
        }
        if (cmd === 'widget' && (value === 'on' || value === 'off')) {
          enabled = value === 'on';
          publish('widget');
          return;
        }
        if (cmd === 'add') {
          const next = applyAction(state, {
            action: 'add',
            items: [{ title: value }],
            source: 'user',
          });
          const item = next.items.at(-1);
          const active = commit(next, 'add');
          if (active && item) {
            message(`The user added todo #${String(item.id)}: ${item.title}`);
          }
          return;
        }
        if (cmd === 'done' || cmd === 'drop') {
          const id = Number(value);
          const next = applyAction(state, {
            action: 'update',
            id,
            status: cmd === 'done' ? 'done' : 'cancelled',
            ...(cmd === 'drop' ? { note: 'by user' } : {}),
          });
          if (commit(next, cmd)) {
            message(
              `The user marked todo #${String(id)} ${cmd === 'done' ? 'done' : 'cancelled'}.`,
            );
          }
          return;
        }
        if (cmd === 'clear' && (value === '' || value === 'done')) {
          if (!value && unfinished().length > 0) {
            if (!context.hasUI) {
              context.ui.notify(
                'Cannot clear unfinished todo items without confirmation.',
                'warning',
              );
              return;
            }
            const snapshot = ui.snapshot(state);
            if (
              !(await context.ui.confirm('Clear unfinished todo items?', 'Remove all todo items?'))
            ) {
              return;
            }
            if (!ui.isCurrent(snapshot, state)) {
              context.ui.notify('Todo list or branch changed; nothing was cleared.', 'warning');
              return;
            }
          }
          commit({ ...state, items: value ? unfinished() : [] }, 'clear');
          return;
        }
        context.ui.notify(
          'Usage: /todos [add <title>|done <id>|drop <id>|clear [done]|widget on|off]',
          'warning',
        );
      } catch (error) {
        context.ui.notify(error instanceof Error ? error.message : String(error), 'warning');
      }
    },
  });
  pi.events.on('plan-mode/approved/v1', (payload) => {
    if (!sessionActive || !ctx || !isRecord(payload) || !Array.isArray(payload['steps'])) {
      return;
    }
    const context = ctx;
    const submitSignal = payload['signal'] instanceof AbortSignal ? payload['signal'] : undefined;
    const signal =
      submitSignal === undefined
        ? sessionController.signal
        : AbortSignal.any([sessionController.signal, submitSignal]);
    function aborted(): boolean {
      return signal.aborted;
    }
    function isActive(): boolean {
      return sessionActive;
    }
    const steps: unknown[] = payload['steps'];
    const items: Array<{ title: string; verify?: string }> = [];
    for (const step of steps) {
      if (
        !isRecord(step) ||
        typeof step['title'] !== 'string' ||
        (step['verify'] !== undefined && typeof step['verify'] !== 'string')
      ) {
        return;
      }
      const item: { title: string; verify?: string } = { title: step['title'] };
      if (typeof step['verify'] === 'string') {
        item.verify = step['verify'];
      }
      items.push(item);
    }
    const snapshot = ui.snapshot(state);
    async function seed(): Promise<boolean> {
      try {
        if (!isActive() || aborted() || !ui.isCurrent(snapshot, state)) {
          return false;
        }
        let replace = unfinished().length === 0;
        if (!replace && context.hasUI) {
          const choice = await context.ui.select(
            'Add approved plan to todos',
            ['Append', 'Replace', 'Cancel'],
            { signal },
          );
          if (choice !== 'Append' && choice !== 'Replace') {
            return false;
          }
          replace = choice === 'Replace';
        }
        if (!sessionActive || aborted()) {
          return false;
        }
        if (!ui.isCurrent(snapshot, state)) {
          context.ui.notify(
            'todo: list or branch changed while approving the plan; plan was not seeded.',
            'warning',
          );
          return false;
        }
        const base = replace ? { ...state, items: [] } : state;
        return commit(applyAction(base, { action: 'add', items, source: 'plan' }), 'plan');
      } catch (error) {
        context.ui.notify(
          `todo: ${error instanceof Error ? error.message : String(error)}`,
          'warning',
        );
        return false;
      }
    }
    // oxlint-disable-next-line promise/prefer-await-to-then -- register the promise before seeding
    const pending = Promise.resolve().then(seed);
    if (Array.isArray(payload['pending'])) {
      payload['pending'].push(pending);
    }
  });
}
export default function todo(pi: ExtensionAPI): void {
  createTodo(pi);
}
