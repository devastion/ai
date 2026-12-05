/* oxlint-disable eslint/max-lines, eslint/complexity -- the runtime registers related session handlers over shared state */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { emitMetric, isRecord } from '@devastion/pi-lib';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Text, truncateToWidth } from '@earendil-works/pi-tui';
import { Type } from 'typebox';

import { list, widget } from './format.ts';
import { restore } from './restore.ts';
import { applyAction, emptyState } from './state.ts';
import type { Action, TodoState } from './state.ts';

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
const MS_PER_SECOND = 1000;
const MIN_WIDGET_LINES = 2;
const ANIMATION_INTERVAL_MS = 250;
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
  let hidden = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reminded = false;
  let generation = 0;
  let startIds = new Set<number>();
  function unfinished(): TodoState['items'] {
    return state.items.filter((item) => item.status !== 'done' && item.status !== 'cancelled');
  }
  function publish(action: string, status?: string): void {
    if (!ctx) {
      return;
    }
    if (timer) {
      clearTimeout(timer);
    }
    const done = state.items.filter((item) => item.status === 'done').length;
    const open = unfinished();
    const active = state.items.find((item) => item.status === 'in_progress');
    ctx.ui.setStatus(
      'todo',
      open.length > 0 ? `☑ ${String(done)}/${String(state.items.length)}` : undefined,
    );
    if (enabled && !hidden && state.items.length > 0 && ctx.mode === 'tui') {
      const snapshot = state;
      const max = config.widgetLines;
      ctx.ui.setWidget('todo', (tui, theme) => {
        const frames = ['◐', '◓', '◑', '◒'];
        let frame = 0;
        const ticker = snapshot.items.some((item) => item.status === 'in_progress')
          ? setInterval(() => {
              frame = (frame + 1) % frames.length;
              tui.requestRender();
            }, ANIMATION_INTERVAL_MS)
          : undefined;
        return {
          render: (width) =>
            widget(snapshot, max, frames[frame] ?? '◐', (tone, text) => theme.fg(tone, text)).map(
              (text) => truncateToWidth(text, width),
            ),
          invalidate: () => {
            // No cached rendering.
          },
          dispose: () => {
            if (ticker) {
              clearInterval(ticker);
            }
          },
        };
      });
    } else {
      ctx.ui.setWidget(
        'todo',
        enabled && !hidden && state.items.length > 0
          ? widget(state, config.widgetLines, '◐', (_tone, text) => text)
          : undefined,
      );
    }
    if (open.length === 0 && state.items.length > 0 && !hidden) {
      timer = setTimeout(() => {
        hidden = true;
        ctx?.ui.setWidget('todo', undefined);
      }, config.hideAfterDoneSec * MS_PER_SECOND);
    }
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
  function commit(next: TodoState, action: string, status?: string): void {
    state = next;
    hidden = false;
    pi.appendEntry('todo:state', state);
    publish(action, status);
  }
  function message(content: string): void {
    pi.sendMessage({ customType: 'todo', content, display: true }, { deliverAs: 'nextTurn' });
  }
  function follow(context: ExtensionContext): void {
    generation += 1;
    ctx = context;
    state = restore(context.sessionManager.getBranch());
    hidden = false;
    publish('restore');
  }
  pi.on('session_start', async (_event, context) => {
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
    enabled = true;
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
    if (timer) {
      clearTimeout(timer);
    }
    ctx?.ui.setWidget('todo', undefined);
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
    ],
    parameters: schema,
    // oxlint-disable-next-line eslint/max-params, eslint/require-await, typescript/require-await -- pi defines this async tool signature
    execute: async (_id, args, _signal, _update, context) => {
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
        state = applyAction(state, action);
        const change =
          action.action === 'update'
            ? `#${String(action.id)} → ${action.status ?? 'updated'}`
            : action.action;
        if (action.action !== 'list') {
          hidden = false;
          publish(action.action, action.action === 'update' ? action.status : undefined);
        }
        return { content: [{ type: 'text', text: `${change}\n${list(state)}` }], details: state };
      } catch (error) {
        return {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          details: state,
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
          commit(next, 'add');
          if (item) {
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
          commit(next, cmd);
          message(`The user marked todo #${String(id)} ${cmd === 'done' ? 'done' : 'cancelled'}.`);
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
            const initialState = state;
            const initialGeneration = generation;
            if (
              !(await context.ui.confirm('Clear unfinished todo items?', 'Remove all todo items?'))
            ) {
              return;
            }
            if (generation !== initialGeneration || state !== initialState) {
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
    if (!ctx || !isRecord(payload) || !Array.isArray(payload['steps'])) {
      return;
    }
    const context = ctx;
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
    const currentGeneration = generation;
    const initialState = state;
    async function seed(): Promise<boolean> {
      try {
        const replace =
          unfinished().length === 0 ||
          (context.hasUI &&
            (await context.ui.confirm(
              'Replace the current todo list with the plan?',
              'Replace the current todo list with the plan?',
            )));
        if (generation !== currentGeneration || state !== initialState) {
          context.ui.notify(
            'todo: list or branch changed while approving the plan; plan was not seeded.',
            'warning',
          );
          return false;
        }
        const base = replace ? { ...state, items: [] } : state;
        commit(applyAction(base, { action: 'add', items, source: 'plan' }), 'plan');
        return true;
      } catch (error) {
        context.ui.notify(
          `todo: ${error instanceof Error ? error.message : String(error)}`,
          'warning',
        );
        return false;
      }
    }
    const pending = seed();
    if (Array.isArray(payload['pending'])) {
      payload['pending'].push(pending);
    }
  });
}
export default function todo(pi: ExtensionAPI): void {
  createTodo(pi);
}
