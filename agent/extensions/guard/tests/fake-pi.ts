/* oxlint-disable typescript/prefer-readonly-parameter-types, typescript/promise-function-async, typescript/no-unsafe-type-assertion -- test doubles record into mutable arrays, return pre-resolved promises and are partial fakes of pi's API */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

type Handler = (event: unknown, ctx: unknown) => unknown;
type CommandHandler = (args: string, ctx: unknown) => Promise<void>;

export type Notification = { message: string; type: string | undefined };

export type FakeUi = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
  selectCalls: Array<{ title: string; options: string[]; opts: unknown }>;
  /** Answers each select call; the default answers "Deny". */
  answer: (title: string, options: string[]) => Promise<string | undefined>;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  signal: AbortSignal | undefined;
  isProjectTrusted: () => boolean;
  ui: {
    select: (title: string, options: string[], opts?: unknown) => Promise<string | undefined>;
    notify: (message: string, type?: string) => void;
    setStatus: (key: string, text: string | undefined) => void;
  };
};

export type FakePi = {
  api: ExtensionAPI;
  entries: Array<{ type: string; data: unknown }>;
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<unknown>;
  command: (name: string, args: string, ctx: FakeContext) => Promise<void>;
};

export function createFakeUi(): FakeUi {
  return {
    notifications: [],
    statuses: new Map(),
    selectCalls: [],
    answer: () => Promise.resolve('Deny'),
  };
}

export function createContext(
  ui: FakeUi,
  options: { cwd?: string; hasUI?: boolean; trusted?: boolean } = {},
): FakeContext {
  return {
    cwd: options.cwd ?? '/repo',
    hasUI: options.hasUI ?? true,
    signal: undefined,
    isProjectTrusted: () => options.trusted ?? false,
    ui: {
      select: (title, choices, opts) => {
        ui.selectCalls.push({ title, options: choices, opts });
        return ui.answer(title, choices);
      },
      notify: (message, type) => {
        ui.notifications.push({ message, type });
      },
      setStatus: (key, text) => {
        ui.statuses.set(key, text);
      },
    },
  };
}

export function createFakePi(): FakePi {
  const handlers = new Map<string, Handler[]>();
  const commands = new Map<string, CommandHandler>();
  const entries: Array<{ type: string; data: unknown }> = [];
  const api = {
    on: (name: string, handler: Handler): (() => void) => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      return () => {
        handlers.delete(name);
      };
    },
    registerCommand: (name: string, options: { handler: CommandHandler }): void => {
      commands.set(name, options.handler);
    },
    appendEntry: (type: string, data: unknown): void => {
      entries.push({ type, data });
    },
    getAllTools: (): unknown[] => [],
  } as unknown as ExtensionAPI;
  return {
    api,
    entries,
    emit: async (name, event, ctx) => {
      let result: unknown;
      for (const handler of handlers.get(name) ?? []) {
        // Handlers run one after another, as pi runs them.
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential by design
        result = (await handler(event, ctx)) ?? result;
      }
      return result;
    },
    command: async (name, args, ctx) => {
      const handler = commands.get(name);
      if (handler === undefined) {
        throw new Error(`no command ${name}`);
      }
      await handler(args, ctx);
    },
  };
}
