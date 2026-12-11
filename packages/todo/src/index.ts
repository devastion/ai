import { defineExtensionConfig } from '@devastion/config/extension';
import { widgetLines } from '@devastion/ui/display';
import { openSidePanel } from '@devastion/ui/overlay';
import type { SidePanel } from '@devastion/ui/overlay';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { name, schema } from './config.ts';
import { apply, EMPTY, listText, replaceOpen } from './state.ts';
import type { TodoAction, TodoState } from './state.ts';

const STATE_ENTRY = 'todo-state';
const WIDGET = 'todo';
const PLAN_APPROVED = 'plan:approved';
const PANEL_TITLE = 'Todo';
const SCROLL_ROWS = 5;

const ACTIONS: ReadonlyArray<TodoAction> = [
  'add',
  'update',
  'complete',
  'remove',
  'list',
];

const parameters = Type.Object({
  action: Type.Union(
    ACTIONS.map((action) => Type.Literal(action)),
    {
      description:
        'add: new item (text). update: change an item (id, text and/or done). complete: mark an item done (id). remove: delete an item (id). list: show the list.',
    },
  ),
  id: Type.Optional(
    Type.Number({
      description: 'The item number, for update/complete/remove.',
    }),
  ),
  text: Type.Optional(
    Type.String({ description: 'The item text, for add and update.' }),
  ),
  done: Type.Optional(
    Type.Boolean({ description: 'For update: set or clear the done mark.' }),
  ),
});

function isTodoState(value: unknown): value is TodoState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'todos' in value &&
    Array.isArray(value.todos) &&
    'nextId' in value &&
    typeof value.nextId === 'number'
  );
}

function stepsOf(payload: unknown): Array<string> | undefined {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('steps' in payload)
  ) {
    return undefined;
  }
  const { steps } = payload;
  if (!Array.isArray(steps)) {
    return undefined;
  }
  const texts = steps.filter((s): s is string => typeof s === 'string');
  return texts.length === steps.length ? texts : undefined;
}

export default function todo(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  const { enabled, display } = config.get();
  if (!enabled) {
    return;
  }

  let state: TodoState = EMPTY;
  let current: ExtensionContext | undefined;
  let unsubscribe: (() => void) | undefined;
  let panel: SidePanel | undefined;
  let panelFits = true;
  let widgetChosen = false;

  function showWidget(ctx: ExtensionContext): void {
    if (!ctx.hasUI) {
      return;
    }
    const lines =
      state.todos.length === 0
        ? undefined
        : widgetLines(ctx.ui.theme, state.todos);
    if (display === 'overlay' && ctx.mode === 'tui' && lines) {
      panel ??= openSidePanel(ctx.ui, {
        title: PANEL_TITLE,
        lines,
        onFitChange: (fits) => {
          panelFits = fits;
          if (current) {
            showWidget(current);
          }
        },
      });
      panel.setLines(lines);
    }
    const inPanel = panel !== undefined && panelFits && !widgetChosen;
    panel?.setHidden(lines === undefined || widgetChosen);
    ctx.ui.setWidget(WIDGET, inPanel ? undefined : lines);
  }

  function reconstruct(ctx: ExtensionContext): void {
    state = EMPTY;
    for (const entry of ctx.sessionManager.getBranch()) {
      let data: unknown;
      if (entry.type === 'custom' && entry.customType === STATE_ENTRY) {
        data = entry.data;
      } else if (
        entry.type === 'message' &&
        entry.message.role === 'toolResult' &&
        entry.message.toolName === 'todo'
      ) {
        data = entry.message.details;
      }
      if (isTodoState(data)) {
        state = { todos: data.todos, nextId: data.nextId };
      }
    }
    showWidget(ctx);
  }

  pi.on('session_start', (_event, ctx) => {
    current = ctx;
    reconstruct(ctx);
    unsubscribe?.();
    unsubscribe = pi.events.on(PLAN_APPROVED, (payload) => {
      const steps = stepsOf(payload);
      if (steps === undefined) {
        return;
      }
      state = replaceOpen(state, steps);
      pi.appendEntry(STATE_ENTRY, state);
      if (current) {
        showWidget(current);
      }
    });
  });
  pi.on('session_tree', (_event, ctx) => {
    reconstruct(ctx);
  });
  pi.on('session_shutdown', () => {
    unsubscribe?.();
    unsubscribe = undefined;
    current = undefined;
    panel?.close();
    panel = undefined;
  });

  if (display === 'overlay') {
    pi.registerShortcut('alt+t', {
      description: 'Show the todo list in the side panel or the widget',
      handler: (ctx) => {
        widgetChosen = !widgetChosen;
        showWidget(ctx);
      },
    });
    pi.registerShortcut('ctrl+shift+k', {
      description: 'Scroll the todo side panel up',
      handler: () => {
        panel?.scroll(-SCROLL_ROWS);
      },
    });
    pi.registerShortcut('ctrl+shift+j', {
      description: 'Scroll the todo side panel down',
      handler: () => {
        panel?.scroll(SCROLL_ROWS);
      },
    });
  }

  pi.registerTool({
    name: 'todo',
    label: 'Todo',
    description:
      'Keep a todo list for multi-step work: add, update, complete, remove or list items. Every result returns the full list, counts first.',
    promptSnippet: 'Track multi-step work on a todo list',
    promptGuidelines: [
      'For work with several steps, add them to the todo list with todo, and complete each one as you finish it.',
    ],
    parameters,
    execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const outcome = apply(state, params);
      state = outcome.state;
      showWidget(ctx);
      const text = listText(state.todos, outcome.message);
      return Promise.resolve({
        content: [{ type: 'text', text }],
        details: {
          todos: state.todos,
          nextId: state.nextId,
          ...(outcome.error !== undefined && { error: outcome.error }),
        },
      });
    },
  });
}
