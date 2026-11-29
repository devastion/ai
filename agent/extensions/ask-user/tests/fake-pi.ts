/* oxlint-disable typescript/prefer-readonly-parameter-types, max-params, require-await, no-empty-function, avoid-new, no-await-in-loop, consistent-function-scoping, func-style, typescript/no-unsafe-type-assertion -- test double mirroring pi's mutable, callback-heavy platform types */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

type Handler = (event: unknown, ctx: unknown) => unknown;

export type Registered = {
  name: string;
  label: string;
  description: string;
  promptSnippet: string;
  promptGuidelines: string[];
  exposure: string;
  outputSchema: unknown;
  parameters: unknown;
  execute: (
    id: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: FakeContext,
  ) => Promise<{
    content: Array<{ type: string; text: string }>;
    details: Record<string, unknown>;
    structuredContent?: unknown;
    isError?: boolean;
  }>;
  renderCall: (
    args: unknown,
    theme: unknown,
    context: unknown,
  ) => { render: (width: number) => string[] };
  renderResult: (
    result: unknown,
    options: { expanded: boolean; isPartial: boolean },
    theme: unknown,
    context: unknown,
  ) => { render: (width: number) => string[] };
};

export type Component = {
  render: (width: number) => readonly string[];
  handleInput?: (data: string) => void;
};

export type PendingDialog = {
  component: Component;
  options: unknown;
  /** Keys as raw data, same as a terminal would send. */
  press: (...data: string[]) => void;
};

export type FakeUi = {
  notifications: Array<{ message: string; type: string | undefined }>;
  selects: Array<{ title: string; options: string[]; opts: unknown }>;
  dialogs: PendingDialog[];
  /** Answers select calls in order; `undefined` dismisses. */
  selectAnswers: Array<string | undefined>;
  inputAnswers: Array<string | undefined>;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  mode: string;
  signal: AbortSignal | undefined;
  ui: {
    notify: (message: string, type?: string) => void;
    select: (title: string, options: string[], opts?: unknown) => Promise<string | undefined>;
    input: (title: string, placeholder?: string, opts?: unknown) => Promise<string | undefined>;
    custom: (
      factory: (
        tui: unknown,
        theme: unknown,
        kb: unknown,
        done: (value: unknown) => void,
      ) => Component,
      options?: unknown,
    ) => Promise<unknown>;
  };
};

export const KEYS = {
  enter: '\r',
  escape: '\u001B',
  up: '\u001B[A',
  down: '\u001B[B',
  left: '\u001B[D',
  right: '\u001B[C',
  tab: '\t',
  space: ' ',
  backspace: '\u007F',
} as const;

const BINDINGS: Record<string, string> = {
  'tui.select.confirm': KEYS.enter,
  'tui.select.cancel': KEYS.escape,
  'tui.select.up': KEYS.up,
  'tui.select.down': KEYS.down,
  'tui.editor.cursorLeft': KEYS.left,
  'tui.editor.cursorRight': KEYS.right,
  'tui.input.tab': KEYS.tab,
};

const THEME = {
  fg: (_color: string, text: string): string => text,
  bold: (text: string): string => text,
};

export type FakePi = {
  api: ExtensionAPI;
  tool: () => Registered;
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<void>;
};

export function createFakeUi(): FakeUi {
  return { notifications: [], selects: [], dialogs: [], selectAnswers: [], inputAnswers: [] };
}

export function createContext(
  ui: FakeUi,
  options: { hasUI?: boolean; mode?: string; signal?: AbortSignal } = {},
): FakeContext {
  return {
    cwd: '/repo',
    hasUI: options.hasUI ?? true,
    mode: options.mode ?? 'tui',
    signal: options.signal,
    ui: {
      notify: (message, type) => {
        ui.notifications.push({ message, type });
      },
      select: async (title, opts, extra) => {
        ui.selects.push({ title, options: opts, opts: extra });
        return ui.selectAnswers.shift();
      },
      input: async () => ui.inputAnswers.shift(),
      custom: async (factory, customOptions) => {
        let finish: (value: unknown) => void = () => {};
        const promise = new Promise<unknown>((resolve) => {
          finish = resolve;
        });
        const kb = { matches: (data: string, id: string): boolean => BINDINGS[id] === data };
        const component = factory({ requestRender: () => {} }, THEME, kb, finish);
        ui.dialogs.push({
          component,
          options: customOptions,
          press: (...data) => {
            for (const item of data) {
              component.handleInput?.(item);
            }
          },
        });
        return promise;
      },
    },
  };
}

export function createFakePi(): FakePi {
  const handlers = new Map<string, Handler[]>();
  let registered: Registered | undefined;
  const api = {
    on: (name: string, handler: Handler): void => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    registerTool: (tool: Registered): void => {
      registered = tool;
    },
  } as unknown as ExtensionAPI;
  return {
    api,
    tool: () => {
      if (registered === undefined) {
        throw new Error('no tool registered');
      }
      return registered;
    },
    emit: async (name, event, ctx) => {
      for (const handler of handlers.get(name) ?? []) {
        await handler(event, ctx);
      }
    },
  };
}
