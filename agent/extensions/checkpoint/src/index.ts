import {
  completeSubcommands,
  isRecord,
  parseSshStatus,
  SSH_STATUS_EVENT,
  SSH_STATUS_REQUEST_EVENT,
} from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { runCheckpoint, runUndo } from './commands.ts';
import { loadConfig } from './config.ts';
import { checkpointTree } from './entries.ts';
import { CheckpointSession } from './session.ts';
import type { SessionDeps } from './session.ts';
import { realGitRunner } from './shadow.ts';
import type { Shadow } from './shadow.ts';
import { captureTree } from './snapshot.ts';

const SUBCOMMANDS = [
  { value: 'list', description: 'List checkpoints' },
  { value: 'diff', description: 'Diff against checkpoint <n>' },
  { value: 'restore', description: 'Restore checkpoint <n>' },
  { value: 'save', description: 'Save a checkpoint now' },
] as const;

export { realGitRunner } from './shadow.ts';
export type { GitResult, GitRun, GitRunner } from './shadow.ts';

export const NEWER_FILES_NOTICE =
  'Files differ from this point in the session. /checkpoint restore <n> to bring them back.';

export function realDeps(): SessionDeps {
  return {
    run: realGitRunner,
    root: () => agentConfigPath('checkpoints'),
    loadConfig,
  };
}

export type Checkpoint = {
  readonly install: (pi: ExtensionAPI) => void;
  /** Resolves when background trimming and cleanup have finished. For tests. */
  readonly settled: () => Promise<void>;
};

async function filesDiffer(
  session: CheckpointSession,
  shadow: Shadow,
  tree: string,
): Promise<boolean> {
  const capture = await session.serial(captureTree, shadow, session.config);
  return capture.kind === 'tree' && capture.tree !== tree;
}

function newestTree(branch: readonly unknown[]): string | undefined {
  for (const entry of branch.toReversed()) {
    const found = isRecord(entry) ? checkpointTree(entry) : undefined;
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** Builds the extension. Tests inject the git runner and the storage root. */
export function createCheckpoint(deps: SessionDeps): Checkpoint {
  let session: CheckpointSession | undefined;
  return {
    settled: async () => {
      await session?.settled();
    },
    install: (pi) => {
      const state = new CheckpointSession(pi, deps);
      session = state;
      let unsubscribe: (() => void) | undefined;

      pi.on('session_start', async (_event, ctx) => {
        unsubscribe?.();
        unsubscribe = pi.events.on(SSH_STATUS_EVENT, (payload) => {
          const status = parseSshStatus(payload);
          if (status !== undefined) {
            state.setSsh(status.active);
          }
        });
        pi.events.emit(SSH_STATUS_REQUEST_EVENT, {});
        try {
          await state.start(ctx);
        } catch (error: unknown) {
          ctx.ui.notify(
            `checkpoint: startup failed (${error instanceof Error ? error.message : String(error)})`,
            'warning',
          );
        }
        state.updateStatus();
      });
      pi.on('session_shutdown', () => {
        unsubscribe?.();
        unsubscribe = undefined;
      });
      pi.on('turn_start', (event) => {
        state.onTurnStart(event.turnIndex);
      });
      pi.on('before_agent_start', (event) => {
        if ('prompt' in event) {
          state.onPrompt(event.prompt);
        }
      });
      pi.on('tool_call', async (event, ctx) => {
        await state.beforeTool(event, ctx);
      });
      pi.on('session_tree', async (_event, ctx) => {
        const { shadow } = state;
        const tree = newestTree(ctx.sessionManager.getBranch());
        if (!state.active || shadow === undefined || tree === undefined) {
          return;
        }
        try {
          if (await filesDiffer(state, shadow, tree)) {
            ctx.ui.notify(NEWER_FILES_NOTICE, 'info');
          }
        } catch (error: unknown) {
          state.handleFailure(error);
        }
      });

      pi.registerCommand('undo', {
        description: 'Restore the project files to the newest checkpoint that differs',
        handler: async (_args, ctx) => {
          await runUndo(state, ctx);
        },
      });
      pi.registerCommand('checkpoint', {
        description: 'File checkpoints: /checkpoint [list] | diff <n> | restore <n> | save',
        getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
        handler: async (args, ctx) => {
          await runCheckpoint(pi, state, args, ctx);
        },
      });
    },
  };
}

/** Snapshots project files before each file-changing turn so `/undo` can restore them. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function checkpoint(pi: ExtensionAPI): void {
  createCheckpoint(realDeps()).install(pi);
}
