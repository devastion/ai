import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

/**
 * Minimal stand-in for the pi API: records what an extension registers so tests
 * can call tools, commands and event handlers directly. It covers only the
 * methods used here. Add a method when an extension needs one; anything
 * missing throws so a gap fails loudly.
 */

type Handler = (event: unknown, ctx: FakeContext) => unknown;
type Tool = {
  name: string;
  execute: (
    id: string,
    params: unknown,
    signal?: AbortSignal,
    onUpdate?: unknown,
    ctx?: FakeContext,
  ) => Promise<{
    content: Array<{ type: string; text?: string }>;
    details?: unknown;
    isError?: boolean;
  }>;
  [key: string]: unknown;
};
type Command = {
  description?: string;
  handler: (args: string, ctx: FakeContext) => Promise<void> | void;
};

export type FakeContext = {
  hasUI: boolean;
  mode: 'tui' | 'rpc' | 'json' | 'print';
  cwd: string;
  notifications: Array<{ message: string; level: string }>;
  ui: {
    notify: (message: string, level?: string) => void;
    confirm: (title: string, message: string) => Promise<boolean>;
    setStatus: (id: string, text: string | undefined) => void;
    setWidget: (id: string, lines: string[] | undefined) => void;
  };
  sessionManager: { getBranch: () => unknown[]; getEntries: () => unknown[] };
};

export function createFakeContext(
  opts: { branch?: unknown[]; hasUI?: boolean; confirm?: boolean } = {},
): FakeContext {
  const notifications: FakeContext['notifications'] = [];
  return {
    hasUI: opts.hasUI ?? false,
    mode: opts.hasUI ? 'tui' : 'print',
    cwd: process.cwd(),
    notifications,
    ui: {
      notify: (message, level = 'info') => {
        notifications.push({ message, level });
      },
      confirm: async () => opts.confirm ?? false,
      setStatus: () => {},
      setWidget: () => {},
    },
    sessionManager: {
      getBranch: () => opts.branch ?? [],
      getEntries: () => opts.branch ?? [],
    },
  };
}

export function createFakePi() {
  const tools = new Map<string, Tool>();
  const commands = new Map<string, Command>();
  const handlers = new Map<string, Handler[]>();

  const api = {
    registerTool: (def: Tool) => {
      tools.set(def.name, def);
    },
    registerCommand: (name: string, def: Command) => {
      commands.set(name, def);
    },
    on: (event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    },
  };

  const pi = new Proxy(api, {
    get(target, prop) {
      if (typeof prop !== 'string') {
        return undefined;
      } // symbols from inspect/await probes
      if (prop in target) {
        return target[prop as keyof typeof target];
      }
      throw new Error(`fake-pi: pi.${prop} is not implemented`);
    },
  }) as unknown as ExtensionAPI;

  return {
    pi,
    tools,
    commands,
    /** Run every handler for an event in registration order and return their results. */
    async emit(event: string, payload: unknown, ctx: FakeContext): Promise<unknown[]> {
      const results: unknown[] = [];
      for (const h of handlers.get(event) ?? []) {
        results.push(await h(payload, ctx));
      }
      return results;
    },
    tool(name: string): Tool {
      const t = tools.get(name);
      if (!t) {
        throw new Error(`fake-pi: tool ${name} was not registered`);
      }
      return t;
    },
  };
}
