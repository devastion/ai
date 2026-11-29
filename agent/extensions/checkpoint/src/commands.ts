import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { annotationsOf } from './entries.ts';
import {
  buildItems,
  findItem,
  formatItem,
  listHeader,
  newestDiffering,
  countSnapshots,
} from './list.ts';
import type { ListItem } from './list.ts';
import { applyRestore, diffSinceCheckpoint, planRestore } from './restore.ts';
import { IDLE_REFUSAL, SSH_REFUSAL } from './session.ts';
import type { CheckpointSession } from './session.ts';
import { diskUsageBytes } from './shadow.ts';
import { captureTree, readChain } from './snapshot.ts';
import { confirmText, describeCounts, formatBytes, formatDiff } from './summary.ts';

export const USAGE = 'Usage: /checkpoint [list] | diff <n> | restore <n> | save';
const DISABLED = 'Checkpoints are turned off (checkpoint.json, enabled: false).';

function inactiveReason(session: CheckpointSession): string | undefined {
  if (!session.config.enabled) {
    return DISABLED;
  }
  if (session.ssh) {
    return SSH_REFUSAL;
  }
  if (session.isDisabledByGit) {
    return 'checkpoint: git not found; checkpoints are off for this session';
  }
  return undefined;
}

function refusal(session: CheckpointSession, ctx: ExtensionContext): string | undefined {
  const inactive = inactiveReason(session);
  if (inactive !== undefined) {
    return inactive;
  }
  return ctx.hasUI && ctx.isIdle() ? undefined : IDLE_REFUSAL;
}

async function loadItems(session: CheckpointSession, ctx: ExtensionContext): Promise<ListItem[]> {
  const { shadow } = session;
  if (shadow === undefined || !(await shadow.exists())) {
    return [];
  }
  const chain = await session.serial(readChain, shadow);
  return buildItems(chain, annotationsOf(ctx.sessionManager.getEntries()));
}

async function restoreItem(
  session: CheckpointSession,
  ctx: ExtensionContext,
  item: ListItem,
): Promise<void> {
  const { shadow } = session;
  if (shadow === undefined) {
    return;
  }
  const plan = await session.serial(planRestore, shadow, session.config, item.tree);
  if (plan.kind === 'too-many') {
    ctx.ui.notify(`checkpoint: ${String(plan.count)} files exceed maxFiles`, 'warning');
    return;
  }
  const label = String(item.n);
  const confirmed = await ctx.ui.confirm(`Restore checkpoint ${label}?`, confirmText(plan.counts));
  if (!confirmed) {
    return;
  }
  await session.serial(applyRestore, shadow, session.config, {
    targetTree: item.tree,
    meta: { session: shadow.sessionId, turn: item.turn, entryId: ctx.sessionManager.getLeafId() },
    ...(session.parentId === undefined ? {} : { parentSessionId: session.parentId }),
  });
  session.reportRestore(plan.counts.modified + plan.counts.restored + plan.counts.deleted);
  ctx.ui.notify(
    `Restored checkpoint ${label} (${describeCounts(plan.counts)}). /undo to revert.`,
    'info',
  );
}

export async function runUndo(session: CheckpointSession, ctx: ExtensionContext): Promise<void> {
  const refused = refusal(session, ctx);
  if (refused !== undefined) {
    ctx.ui.notify(refused, 'warning');
    return;
  }
  const { shadow } = session;
  if (shadow === undefined || !(await shadow.exists())) {
    ctx.ui.notify('No checkpoints to restore.', 'info');
    return;
  }
  const capture = await session.serial(captureTree, shadow, session.config);
  const items = await loadItems(session, ctx);
  const target = capture.kind === 'tree' ? newestDiffering(items, capture.tree) : items.at(0);
  if (target === undefined) {
    ctx.ui.notify('Nothing to undo: the files match the newest checkpoint.', 'info');
    return;
  }
  await restoreItem(session, ctx, target);
}

async function showList(
  pi: ExtensionAPI,
  session: CheckpointSession,
  ctx: ExtensionContext,
): Promise<void> {
  const { shadow } = session;
  const items = await loadItems(session, ctx);
  if (shadow === undefined || items.length === 0) {
    ctx.ui.notify('No checkpoints yet.', 'info');
    return;
  }
  const header = listHeader(
    countSnapshots(items, shadow.sessionId),
    formatBytes(await diskUsageBytes(shadow.dir)),
  );
  const lines = items.map((item) => formatItem(item));
  if (ctx.mode !== 'tui' || !ctx.hasUI) {
    pi.sendMessage({
      customType: 'checkpoint:list',
      content: [header, ...lines].join('\n'),
      display: true,
    });
    return;
  }
  const choice = await ctx.ui.select(header, lines);
  const chosen = items.find((_item, index) => lines[index] === choice);
  if (chosen === undefined) {
    return;
  }
  const refused = refusal(session, ctx);
  if (refused !== undefined) {
    ctx.ui.notify(refused, 'warning');
    return;
  }
  await restoreItem(session, ctx, chosen);
}

async function showDiff(
  pi: ExtensionAPI,
  session: CheckpointSession,
  ctx: ExtensionContext,
  item: ListItem,
): Promise<void> {
  const { shadow } = session;
  if (shadow === undefined) {
    return;
  }
  const stat = await session.serial(diffSinceCheckpoint, shadow, session.config, item.tree);
  const skipped = annotationsOf(ctx.sessionManager.getEntries()).get(item.tree)?.skipped ?? [];
  pi.sendMessage({
    customType: 'checkpoint:diff',
    content: formatDiff(stat, skipped),
    display: true,
  });
}

async function save(session: CheckpointSession, ctx: ExtensionContext): Promise<void> {
  const outcome = await session.snapshot('manual');
  if (outcome.kind === 'created') {
    ctx.ui.notify(`Saved checkpoint (${String(outcome.filesChanged)} files changed).`, 'info');
  } else if (outcome.kind === 'reused') {
    ctx.ui.notify('Nothing changed since the last checkpoint.', 'info');
  } else {
    ctx.ui.notify(`checkpoint: ${String(outcome.count)} files exceed maxFiles`, 'warning');
  }
}

async function withItem(
  session: CheckpointSession,
  ctx: ExtensionContext,
  text: string,
  action: (item: ListItem) => Promise<void>,
): Promise<void> {
  const item = findItem(await loadItems(session, ctx), text);
  if (item === undefined) {
    ctx.ui.notify(`No checkpoint "${text}". ${USAGE}`, 'warning');
    return;
  }
  await action(item);
}

/** `/checkpoint [list] | diff <n> | restore <n> | save` */
export async function runCheckpoint(
  pi: ExtensionAPI,
  session: CheckpointSession,
  args: string,
  ctx: ExtensionContext,
): Promise<void> {
  const [subcommand = 'list', ...rest] = args.trim().split(/\s+/u);
  const text = rest.join(' ');
  const inactive = inactiveReason(session);
  if (inactive !== undefined && subcommand !== 'list') {
    ctx.ui.notify(inactive, 'warning');
    return;
  }
  switch (subcommand === '' ? 'list' : subcommand) {
    case 'list': {
      await showList(pi, session, ctx);
      return;
    }
    case 'diff': {
      await withItem(session, ctx, text, async (item) => {
        await showDiff(pi, session, ctx, item);
      });
      return;
    }
    case 'restore': {
      const refused = refusal(session, ctx);
      if (refused !== undefined) {
        ctx.ui.notify(refused, 'warning');
        return;
      }
      await withItem(session, ctx, text, async (item) => {
        await restoreItem(session, ctx, item);
      });
      return;
    }
    case 'save': {
      await save(session, ctx);
      return;
    }
    default: {
      ctx.ui.notify(USAGE, 'warning');
    }
  }
}
