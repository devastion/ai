import { defineExtensionConfig } from '@devastion/config/extension';
import { createDialogs } from '@devastion/ui/dialogs';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import {
  currentTree,
  differingFiles,
  prune,
  restore,
  snapshot,
  treeOf,
  workTree,
} from './git.ts';
import {
  CHECKPOINT_ENTRY,
  checkpointsOf,
  forkLeaf,
  restorePoint,
} from './points.ts';

interface Session {
  root: string;
  last: string | undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function checkpoint(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }
  const dialogs = createDialogs(pi, name);
  const refPrefix = `refs/${APP_NAME}/checkpoints`;
  let session: Session | undefined;
  let warned = false;

  function warn(ctx: ExtensionContext, error: unknown): void {
    if (!warned) {
      warned = true;
      ctx.ui.notify(
        `Checkpoints unavailable: ${errorMessage(error)}`,
        'warning',
      );
    }
  }

  async function record(ctx: ExtensionContext): Promise<void> {
    const leafId = ctx.sessionManager.getLeafId();
    if (session === undefined || leafId === null) {
      return;
    }
    try {
      session.last = await snapshot(session.root, refPrefix, session.last);
      pi.appendEntry(CHECKPOINT_ENTRY, {
        entryId: leafId,
        commit: session.last,
      });
    } catch (error) {
      warn(ctx, error);
    }
  }

  async function offer(
    ctx: ExtensionContext,
    leafId: string | null,
  ): Promise<void> {
    if (session === undefined) {
      return;
    }
    const { root } = session;
    try {
      const commit = restorePoint(
        (id) => ctx.sessionManager.getEntry(id),
        leafId,
        checkpointsOf(ctx.sessionManager.getEntries()),
      );
      if (commit === undefined) {
        return;
      }
      const target = await treeOf(root, commit);
      const current = await currentTree(root);
      if (current === target) {
        return;
      }
      const files = await differingFiles(root, target, current);
      const confirmed = await dialogs.confirm(ctx, {
        title: 'Restore files to this point?',
        body: `${files.length} files differ`,
      });
      if (!confirmed) {
        return;
      }
      const undo = await restore(root, commit, refPrefix);
      ctx.ui.notify(
        `Files restored. Undo: git checkout ${undo.slice(0, 7)} -- :/`,
        'info',
      );
    } catch (error) {
      warn(ctx, error);
    }
  }

  pi.on('session_start', async (_event, ctx) => {
    session = undefined;
    if (!ctx.hasUI) {
      return;
    }
    const root = await workTree(ctx.cwd);
    if (root === undefined) {
      return;
    }
    const last = [...checkpointsOf(ctx.sessionManager.getBranch()).values()].at(
      -1,
    );
    session = { root, last };
    try {
      await prune(root, refPrefix, config.get().retentionDays, Date.now());
    } catch (error) {
      warn(ctx, error);
    }
  });

  pi.on('turn_start', async (_event, ctx) => {
    await record(ctx);
  });

  pi.on('agent_settled', async (_event, ctx) => {
    await record(ctx);
  });

  pi.on('session_before_fork', async (event, ctx) => {
    await offer(
      ctx,
      forkLeaf(
        (id) => ctx.sessionManager.getEntry(id),
        event.entryId,
        event.position,
      ),
    );
  });

  pi.on('session_tree', async (event, ctx) => {
    await offer(ctx, event.newLeafId);
  });
}
