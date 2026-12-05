import { readBridgeJson } from './bridge.ts';
import type { CommandHandler } from './types.ts';
import { logError, logWarn } from './util.ts';

export type CommandRegistry = {
  register: (type: string, fn: CommandHandler) => void;
  /** Starts a handler for each command, without awaiting them. */
  dispatch: (commands: readonly unknown[]) => void;
};

/** Reads an inbox response body. Throws when it is not a JSON array. */
export async function readInbox(response: Response): Promise<unknown[]> {
  const commands = await readBridgeJson(response);
  if (!Array.isArray(commands)) {
    throw new TypeError('invalid inbox response');
  }
  const list: unknown[] = commands;
  return list;
}

async function runCommand(fn: CommandHandler, payload: unknown): Promise<void> {
  // Defer to a microtask so handlers run after the inbox batch is read.
  await Promise.resolve();
  try {
    await fn(payload);
  } catch (error) {
    logError('[hs-bridge] command failed:', error);
  }
}

/** A handler registry owned by one extension instance. */
export function createCommandRegistry(): CommandRegistry {
  const handlers = new Map<string, CommandHandler>();
  return {
    register: (type, fn) => {
      handlers.set(type, fn);
    },
    dispatch: (commands) => {
      for (const command of commands) {
        if (
          command === null ||
          typeof command !== 'object' ||
          !('type' in command) ||
          typeof command.type !== 'string' ||
          !('id' in command) ||
          typeof command.id !== 'string'
        ) {
          logWarn('[hs-bridge] invalid command');
        } else {
          const fn = handlers.get(command.type);
          if (fn) {
            void runCommand(fn, 'payload' in command ? command.payload : undefined);
          } else {
            // The type comes from the bridge: never echo it, it may hold control characters or secrets.
            logWarn('[hs-bridge] unknown command');
          }
        }
      }
    },
  };
}
