import {
  completeSubcommands,
  parseSshStatus,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
} from '@devastion/pi-lib';
import { describeError } from '@devastion/pi-lib/config';
import { copyToClipboard } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { createWorktree, finish, listAll, removeWorktree, switchTo } from './commands.ts';
import { loadConfig } from './config.ts';
import { bindExec, refuse, RefusalError } from './repo.ts';
import type { Deps, Env } from './repo.ts';

export { CREATED_ENTRY } from './repo.ts';
export type { Deps } from './repo.ts';

export const COMMAND = 'worktree';

export const realDeps: Deps = {
  // oxlint-disable-next-line eslint/require-await -- returns the promise unchanged
  loadConfig: async () => loadConfig(),
  // oxlint-disable-next-line eslint/require-await -- returns the promise unchanged
  copyToClipboard: async (text) => copyToClipboard(text),
};

const SUBCOMMANDS = [
  { value: 'new', description: 'new <name> [base]: create a worktree and branch' },
  { value: 'list', description: 'list worktrees' },
  { value: 'switch', description: 'switch <name>: how to continue in a worktree' },
  { value: 'done', description: 'finish the current worktree' },
  { value: 'remove', description: 'remove <name>: remove a worktree, keep its branch' },
];

const USAGE = 'Usage: /worktree new <name> [base] | list | switch <name> | done | remove <name>';

async function run(env: Env, args: string, ctx: ExtensionCommandContext): Promise<void> {
  if (env.ssh) {
    return refuse('/worktree is not available during an ssh session.');
  }
  // oxlint-disable-next-line eslint/no-param-reassign -- the environment is the mutable holder of the running command's signal
  env.signal = ctx.signal;
  const [sub = '', ...rest] = args.split(/\s+/u).filter((word) => word !== '');
  switch (sub) {
    case 'new': {
      await createWorktree(env, ctx, rest);
      break;
    }
    case 'list': {
      await listAll(env, ctx);
      break;
    }
    case 'switch': {
      await switchTo(env, ctx, rest);
      break;
    }
    case 'done': {
      await finish(env, ctx);
      break;
    }
    case 'remove': {
      await removeWorktree(env, ctx, rest);
      break;
    }
    default: {
      return refuse(USAGE);
    }
  }
  return undefined;
}

/** Runs tasks in separate git worktrees: `/worktree new | list | switch | done | remove`. */
export function createWorktreeExtension(pi: ExtensionAPI, deps: Deps): void {
  const env: Env = {
    pi,
    exec: bindExec(pi, () => env.signal),
    deps,
    ssh: false,
    signal: undefined,
  };
  let unsubscribe: (() => void) | undefined;

  pi.on('session_start', () => {
    unsubscribe?.();
    unsubscribe = pi.events.on(SSH_STATUS_EVENT, (payload) => {
      const status = parseSshStatus(payload);
      if (status !== undefined) {
        env.ssh = status.active;
      }
    });
    pi.events.emit(SSH_STATUS_REQUEST_EVENT, {});
  });
  pi.on('session_shutdown', () => {
    unsubscribe?.();
    unsubscribe = undefined;
  });

  pi.registerCommand(COMMAND, {
    description: 'Run tasks in separate git worktrees: new, list, switch, done, remove',
    getArgumentCompletions: (prefix: string) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args: string, ctx: ExtensionCommandContext) => {
      try {
        await run(env, args, ctx);
      } catch (error: unknown) {
        ctx.ui.notify(
          error instanceof RefusalError ? error.message : describeError(error),
          'error',
        );
      }
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function worktree(pi: ExtensionAPI): void {
  createWorktreeExtension(pi, realDeps);
}
