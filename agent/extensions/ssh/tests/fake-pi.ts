/* oxlint-disable typescript/prefer-readonly-parameter-types, typescript/promise-function-async, typescript/no-unsafe-type-assertion, max-lines-per-function, max-params, typescript/strict-void-return, no-empty-function -- test doubles record into mutable arrays and are partial fakes of pi's API */
import { createEventBus } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

type Handler = (event: unknown, ctx: unknown) => unknown;
type CommandHandler = (args: string, ctx: unknown) => Promise<void>;

export type Notification = { message: string; type: string | undefined };

export type FakeUi = {
  notifications: Notification[];
  statuses: Map<string, string | undefined>;
  confirms: Array<{ title: string; message: string }>;
  confirmAnswer: boolean;
};

export type FakeContext = {
  cwd: string;
  hasUI: boolean;
  sessionManager: { getBranch: () => unknown[] };
  ui: {
    notify: (message: string, type?: string) => void;
    setStatus: (key: string, text: string | undefined) => void;
    confirm: (title: string, message: string) => Promise<boolean>;
  };
};

export type RegisteredTool = {
  name: string;
  promptGuidelines?: string[];
  execute: (
    id: string,
    params: unknown,
    signal: AbortSignal | undefined,
    onUpdate: undefined,
    ctx: unknown,
  ) => Promise<{ content: Array<{ type: string; text?: string }> }>;
};

export type FakePi = {
  api: ExtensionAPI;
  entries: Array<{ type: string; data: unknown }>;
  tools: Map<string, RegisteredTool>;
  activeTools: string[];
  flags: Map<string, string | boolean>;
  published: unknown[];
  emit: (name: string, event: unknown, ctx: FakeContext) => Promise<unknown>;
  command: (name: string, args: string, ctx: FakeContext) => Promise<void>;
  completions: (name: string, prefix: string) => Promise<unknown>;
};

export function createFakeUi(): FakeUi {
  return { notifications: [], statuses: new Map(), confirms: [], confirmAnswer: true };
}

export function createContext(
  ui: FakeUi,
  options: { cwd?: string; hasUI?: boolean; branch?: unknown[] } = {},
): FakeContext {
  return {
    cwd: options.cwd ?? '/Users/me/proj',
    hasUI: options.hasUI ?? true,
    sessionManager: { getBranch: () => options.branch ?? [] },
    ui: {
      notify: (message, type) => {
        ui.notifications.push({ message, type });
      },
      setStatus: (key, text) => {
        ui.statuses.set(key, text);
      },
      confirm: (title, message) => {
        ui.confirms.push({ title, message });
        return Promise.resolve(ui.confirmAnswer);
      },
    },
  };
}

export function savedEntry(target: string | null): unknown {
  return { type: 'custom', customType: 'ssh:target', data: { target } };
}

export function createFakePi(): FakePi {
  const handlers = new Map<string, Handler[]>();
  const commands = new Map<
    string,
    { handler: CommandHandler; complete?: ((p: string) => unknown) | undefined }
  >();
  const events = createEventBus();
  const published: unknown[] = [];
  events.on('ssh/status/v1', (data) => published.push(data));
  const fake: FakePi = {
    entries: [],
    tools: new Map(),
    activeTools: ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell', 'other'],
    flags: new Map(),
    published,
    api: undefined as unknown as ExtensionAPI,
    emit: async (name, event, ctx) => {
      let result: unknown;
      for (const handler of handlers.get(name) ?? []) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- handlers run one after another, as pi runs them
        result = (await handler(event, ctx)) ?? result;
      }
      return result;
    },
    command: async (name, args, ctx) => {
      const command = commands.get(name);
      if (command === undefined) {
        throw new Error(`no command ${name}`);
      }
      await command.handler(args, ctx);
    },
    completions: async (name, prefix) => await commands.get(name)?.complete?.(prefix),
  };
  fake.api = {
    events,
    on: (name: string, handler: Handler): (() => void) => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      return () => {};
    },
    registerFlag: (): void => undefined,
    getFlag: (name: string) => fake.flags.get(name),
    registerTool: (tool: RegisteredTool): void => {
      fake.tools.set(tool.name, tool);
    },
    registerCommand: (
      name: string,
      options: { handler: CommandHandler; getArgumentCompletions?: (p: string) => unknown },
    ): void => {
      commands.set(name, { handler: options.handler, complete: options.getArgumentCompletions });
    },
    appendEntry: (type: string, data: unknown): void => {
      fake.entries.push({ type, data });
    },
    getActiveTools: (): string[] => [...fake.activeTools],
    setActiveTools: (names: string[]): void => {
      fake.activeTools = [...names];
    },
  } as unknown as ExtensionAPI;
  return fake;
}
