import { createEventBus } from '@earendil-works/pi-coding-agent';
import type { EventBus, ExtensionAPI } from '@earendil-works/pi-coding-agent';

export type Handler = (event: unknown, ctx: unknown) => unknown;
export type CommandHandler = (args: string, ctx: unknown) => Promise<void> | void;

type Command = {
  readonly handler: CommandHandler;
  readonly complete: ((prefix: string) => unknown) | undefined;
};

export type FakePiCore<Tool extends { name: string } = { name: string }> = {
  /** Pass this to the extension under test. */
  readonly api: ExtensionAPI;
  readonly entries: Array<{ type: string; data: unknown }>;
  /** Tools registered through `registerTool`, by name. */
  readonly tools: Map<string, Tool>;
  readonly flags: Map<string, string | boolean>;
  /** Resolvers registered through `registerToolRenderer`, in registration order. */
  readonly toolRenderers: unknown[];
  readonly events: EventBus;
  activeTools: string[];
  /** Runs the handlers for `name` one after another, as pi does. Returns the last defined result. */
  emit: (name: string, event: unknown, ctx: unknown) => Promise<unknown>;
  /** Runs a registered slash command. Throws when it is unknown. */
  command: (name: string, args: string, ctx: unknown) => Promise<void>;
  completions: (name: string, prefix: string) => Promise<unknown>;
  handlerCount: (name: string) => number;
};

export type FakePiOptions = {
  /** Replaces the default event bus, e.g. one that wraps `emit` and `on` in spies. */
  readonly events?: EventBus;
  /** Extra or overriding members of the fake `ExtensionAPI`. */
  readonly api?: Readonly<Record<string, unknown>>;
};

/**
 * The part of `ExtensionAPI` that every extension test needs: event handlers, commands, entries,
 * tools, flags, active tools and the event bus. Extension-specific members go in `options.api`.
 */
export function createFakePiCore<Tool extends { name: string } = { name: string }>(
  options: FakePiOptions = {},
): FakePiCore<Tool> {
  const handlers = new Map<string, Handler[]>();
  const commands = new Map<string, Command>();
  const events = options.events ?? createEventBus();

  const core: FakePiCore<Tool> = {
    // SAFETY: `api` is assigned below, before `createFakePiCore` returns.
    api: undefined as unknown as ExtensionAPI,
    entries: [],
    tools: new Map(),
    flags: new Map(),
    toolRenderers: [],
    events,
    activeTools: [],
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
    handlerCount: (name) => handlers.get(name)?.length ?? 0,
  };

  // SAFETY: the fake implements only the `ExtensionAPI` members that extension tests call.
  const api = {
    events,
    on: (name: string, handler: Handler): (() => void) => {
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
      return () => {
        handlers.set(
          name,
          (handlers.get(name) ?? []).filter((item) => item !== handler),
        );
      };
    },
    registerCommand: (
      name: string,
      command: { handler: CommandHandler; getArgumentCompletions?: (prefix: string) => unknown },
    ): void => {
      commands.set(name, { handler: command.handler, complete: command.getArgumentCompletions });
    },
    registerTool: (tool: Tool): void => {
      core.tools.set(tool.name, tool);
    },
    registerToolRenderer: (resolver: unknown): void => {
      core.toolRenderers.push(resolver);
    },
    registerFlag: (): void => undefined,
    getFlag: (name: string) => core.flags.get(name),
    appendEntry: (type: string, data: unknown): void => {
      core.entries.push({ type, data });
    },
    getActiveTools: (): string[] => [...core.activeTools],
    setActiveTools: (names: string[]): void => {
      core.activeTools = [...names];
    },
    getAllTools: (): unknown[] => [],
    ...options.api,
  } as unknown as ExtensionAPI;

  return Object.assign(core, { api });
}
