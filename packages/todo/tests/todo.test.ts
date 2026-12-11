import { describe, expect, it, vi } from 'vite-plus/test';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import todo from '../src/index.ts';

vi.mock('@devastion/config/extension', async () => {
  const { Value } = await import('typebox/value');
  return {
    defineExtensionConfig: (
      _pi: unknown,
      options: { schema: Parameters<typeof Value.Default>[0] },
    ) => ({ get: () => Value.Default(options.schema, {}) }),
  };
});

interface TodoCall {
  action: string;
  id?: number;
  text?: string;
  done?: boolean;
}

type SessionEntry =
  | { type: 'custom'; customType: string; data: unknown }
  | {
      type: 'message';
      message: { role: 'toolResult'; toolName: string; details: unknown };
    };

interface FakeCtx {
  hasUI: boolean;
  mode?: string;
  sessionManager: { getBranch(): Array<SessionEntry> };
  ui: {
    theme: Theme;
    setWidget(key: string, lines: Array<string> | undefined): void;
    custom(factory: PanelFactory, options: PanelOptions): Promise<undefined>;
  };
}

interface FakeHandle {
  hidden: boolean;
  setHidden(hidden: boolean): void;
  hide(): void;
}

type PanelFactory = (
  tui: { terminal: { rows: number }; requestRender(): void },
  theme: Theme,
  keybindings: undefined,
  done: (result: undefined) => void,
) => { render(width: number): Array<string> };

interface PanelOptions {
  overlay?: boolean;
  overlayOptions?: { visible?(columns: number, rows: number): boolean };
  onHandle?(handle: FakeHandle): void;
}

interface Theme {
  fg(color: string, text: string): string;
  strikethrough(text: string): string;
}

type Handler = (event: { type: string }, ctx: FakeCtx) => void | Promise<void>;

type Execute = (
  id: string,
  params: TodoCall,
  signal: undefined,
  onUpdate: undefined,
  ctx: FakeCtx,
) => Promise<{ content: Array<{ text: string }>; details: unknown }>;

interface FakeApi {
  on(event: string, handler: Handler): () => void;
  registerTool(definition: { execute: Execute }): void;
  appendEntry(customType: string, data: unknown): void;
  registerShortcut(
    key: string,
    options: { handler(ctx: FakeCtx): void | Promise<void> },
  ): void;
  events: {
    on(channel: string, handler: (data: unknown) => void): () => void;
    emit(channel: string, data: unknown): void;
  };
}

function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

const theme: Theme = {
  fg: (_color, text) => text,
  strikethrough: (text) => text,
};

function startSession(
  options: {
    hasUI?: boolean;
    mode?: string;
    branch?: Array<SessionEntry>;
  } = {},
) {
  const handlers = new Map<string, Array<Handler>>();
  const shortcuts = new Map<string, (ctx: FakeCtx) => void | Promise<void>>();
  const panels: Array<{
    factory: PanelFactory;
    options: PanelOptions;
    handle: FakeHandle;
  }> = [];
  const busHandlers = new Map<string, Array<(data: unknown) => void>>();
  const savedEntries: Array<{ customType: string; data: unknown }> = [];
  let execute: Execute | undefined;
  const events: FakeApi['events'] = {
    on: (channel, handler) => {
      busHandlers.set(channel, [...(busHandlers.get(channel) ?? []), handler]);
      return () => {
        busHandlers.set(
          channel,
          (busHandlers.get(channel) ?? []).filter((h) => h !== handler),
        );
      };
    },
    emit: (channel, data) => {
      for (const handler of busHandlers.get(channel) ?? []) {
        handler(data);
      }
    },
  };
  todo(
    asApi({
      on: (event, handler) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        return () => {};
      },
      registerTool: (definition) => {
        execute = definition.execute;
      },
      appendEntry: (customType, data) => {
        savedEntries.push({ customType, data });
      },
      registerShortcut: (key, { handler }) => {
        shortcuts.set(key, handler);
      },
      events,
    }),
  );

  const widgets: Array<Array<string> | undefined> = [];
  const ctx: FakeCtx = {
    hasUI: options.hasUI ?? true,
    ...(options.mode !== undefined && { mode: options.mode }),
    sessionManager: { getBranch: () => options.branch ?? [] },
    ui: {
      theme,
      setWidget: (_key, lines) => {
        widgets.push(lines);
      },
      custom: (factory, panelOptions) => {
        const handle: FakeHandle = {
          hidden: false,
          setHidden(hidden) {
            handle.hidden = hidden;
          },
          hide() {},
        };
        panels.push({ factory, options: panelOptions, handle });
        panelOptions.onHandle?.(handle);
        return new Promise(() => {});
      },
    },
  };
  const fire = async (event: string) => {
    for (const handler of handlers.get(event) ?? []) {
      await handler({ type: event }, ctx);
    }
  };
  return {
    fire,
    emit: events.emit,
    savedEntries,
    widgets,
    panels,
    press: async (key: string) => {
      await shortcuts.get(key)?.(ctx);
    },
    async call(params: TodoCall) {
      const result = await execute?.('id', params, undefined, undefined, ctx);
      return { text: result?.content[0]?.text ?? '', details: result?.details };
    },
  };
}

describe('todo tool', () => {
  it('adds, updates, completes, removes and lists, counts first', async () => {
    const session = startSession();
    await session.fire('session_start');

    expect(
      (await session.call({ action: 'add', text: 'Read the config' })).text,
    ).toBe(
      'todo: 1 open, 0 done (1 total)\nAdded #1.\n[ ] #1: Read the config',
    );
    await session.call({ action: 'add', text: 'Write the test' });
    expect((await session.call({ action: 'complete', id: 1 })).text).toBe(
      'todo: 1 open, 1 done (2 total)\nCompleted #1.\n[x] #1: Read the config\n[ ] #2: Write the test',
    );
    expect(
      (await session.call({ action: 'update', id: 2, text: 'Write two tests' }))
        .text,
    ).toContain('[ ] #2: Write two tests');
    expect((await session.call({ action: 'remove', id: 1 })).text).toBe(
      'todo: 1 open, 0 done (1 total)\nRemoved #1.\n[ ] #2: Write two tests',
    );
    expect((await session.call({ action: 'list' })).text).toBe(
      'todo: 1 open, 0 done (1 total)\n[ ] #2: Write two tests',
    );
  });

  it('reports a bad call and still returns the list', async () => {
    const session = startSession();
    await session.fire('session_start');
    await session.call({ action: 'add', text: 'One' });
    expect((await session.call({ action: 'complete', id: 9 })).text).toBe(
      'todo: 1 open, 0 done (1 total)\nError: no todo #9\n[ ] #1: One',
    );
  });

  it('shows the list in a widget', async () => {
    const session = startSession();
    await session.fire('session_start');
    await session.call({ action: 'add', text: 'One' });
    await session.call({ action: 'add', text: 'Two' });
    await session.call({ action: 'complete', id: 1 });
    expect(session.widgets.at(-1)).toEqual(['☑ One', '☐ Two']);
  });

  it('renders nothing without a UI', async () => {
    const session = startSession({ hasUI: false });
    await session.fire('session_start');
    await session.call({ action: 'add', text: 'One' });
    expect(session.widgets).toEqual([]);
  });
});

describe('todo overlay', () => {
  it('shows the list in the side panel and switches to the widget with alt+t', async () => {
    const session = startSession({ mode: 'tui' });
    await session.fire('session_start');
    await session.call({ action: 'add', text: 'One' });
    await session.call({ action: 'add', text: 'Two' });
    await session.call({ action: 'complete', id: 1 });

    expect(session.panels).toHaveLength(1);
    const panel = session.panels[0];
    expect(panel?.options.overlay).toBe(true);
    expect(panel?.options.overlayOptions?.visible?.(160, 40)).toBe(true);
    expect(panel?.handle.hidden).toBe(false);
    expect(session.widgets.at(-1)).toBeUndefined();
    const view = panel?.factory(
      { terminal: { rows: 40 }, requestRender: () => {} },
      theme,
      undefined,
      () => {},
    );
    expect(view?.render(30).join('\n')).toMatch(/☑ One[\s\S]*☐ Two/);

    await session.press('alt+t');
    expect(panel?.handle.hidden).toBe(true);
    expect(session.widgets.at(-1)).toEqual(['☑ One', '☐ Two']);
  });
});

describe('todo state in the session', () => {
  const branch: Array<SessionEntry> = [
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolName: 'todo',
        details: { todos: [{ id: 1, text: 'Old', done: false }], nextId: 2 },
      },
    },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolName: 'bash',
        details: { todos: [], nextId: 1 },
      },
    },
    {
      type: 'custom',
      customType: 'todo-state',
      data: {
        todos: [
          { id: 1, text: 'Old', done: true },
          { id: 2, text: 'Newer', done: false },
        ],
        nextId: 3,
      },
    },
  ];

  it('is rebuilt from the branch on start, last state wins', async () => {
    const session = startSession({ branch });
    await session.fire('session_start');
    expect((await session.call({ action: 'list' })).text).toBe(
      'todo: 1 open, 1 done (2 total)\n[x] #1: Old\n[ ] #2: Newer',
    );
    expect(session.widgets.at(-1)).toEqual(['☑ Old', '☐ Newer']);
  });

  it('is rebuilt when the branch changes', async () => {
    const current: Array<SessionEntry> = [];
    const session = startSession({ branch: current });
    await session.fire('session_start');
    current.push(...branch);
    await session.fire('session_tree');
    expect(
      (await session.call({ action: 'add', text: 'Third' })).text,
    ).toContain('#3: Third');
  });

  it('keeps the list in the tool result details', async () => {
    const session = startSession();
    await session.fire('session_start');
    const { details } = await session.call({ action: 'add', text: 'One' });
    expect(details).toEqual({
      todos: [{ id: 1, text: 'One', done: false }],
      nextId: 2,
    });
  });
});

describe('plan:approved', () => {
  it('replaces the open items with the steps and keeps the done ones', async () => {
    const session = startSession();
    await session.fire('session_start');
    await session.call({ action: 'add', text: 'Done thing' });
    await session.call({ action: 'add', text: 'Stale open' });
    await session.call({ action: 'complete', id: 1 });

    session.emit('plan:approved', { steps: ['Step one', 'Step two'] });

    expect((await session.call({ action: 'list' })).text).toBe(
      'todo: 2 open, 1 done (3 total)\n[x] #1: Done thing\n[ ] #3: Step one\n[ ] #4: Step two',
    );
    expect(session.widgets.at(-2)).toEqual([
      '☑ Done thing',
      '☐ Step one',
      '☐ Step two',
    ]);
    expect(session.savedEntries).toHaveLength(1);
  });

  it('ignores a payload without steps and stops listening at shutdown', async () => {
    const session = startSession();
    await session.fire('session_start');
    session.emit('plan:approved', { steps: 'nope' });
    session.emit('plan:approved', undefined);
    await session.fire('session_shutdown');
    session.emit('plan:approved', { steps: ['Late'] });
    expect((await session.call({ action: 'list' })).text).toBe(
      'todo: 0 open, 0 done (0 total)',
    );
  });
});
