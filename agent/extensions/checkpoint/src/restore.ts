import type { CheckpointConfig } from './config.ts';
import type { Shadow } from './shadow.ts';
import { captureTree, commitTree, headCommit, treeOf } from './snapshot.ts';
import { countNameStatus } from './summary.ts';
import type { Counts, CommitMeta } from './summary.ts';

export type RestorePlan =
  | { readonly kind: 'ready'; readonly currentTree: string; readonly counts: Counts }
  | { readonly kind: 'too-many'; readonly count: number };

/** Writes the current files as a tree (no commit) and counts what a restore would change. */
export async function planRestore(
  shadow: Shadow,
  config: CheckpointConfig,
  targetTree: string,
): Promise<RestorePlan> {
  const capture = await captureTree(shadow, config);
  if (capture.kind === 'too-many') {
    return capture;
  }
  const output = await shadow.git(['diff-tree', '-r', '--name-status', capture.tree, targetTree]);
  return { kind: 'ready', currentTree: capture.tree, counts: countNameStatus(output) };
}

export type RestoreRequest = {
  readonly targetTree: string;
  readonly meta: Omit<CommitMeta, 'reason'>;
  readonly parentSessionId?: string;
};

/**
 * Keeps the current files as a `pre-restore` snapshot, then makes the work tree match the target.
 * The index is refreshed from the work tree first, so `read-tree -u --reset` deletes exactly the
 * tracked files the target lacks. It never cleans: ignored and untracked files stay.
 */
export async function applyRestore(
  shadow: Shadow,
  config: CheckpointConfig,
  request: RestoreRequest,
): Promise<boolean> {
  const capture = await captureTree(shadow, config);
  if (capture.kind === 'too-many') {
    throw new Error(`${String(capture.count)} files exceed maxFiles (${String(config.maxFiles)})`);
  }
  const head = await headCommit(shadow, request.parentSessionId);
  const headTree = head === undefined ? undefined : await treeOf(shadow, head);
  const preserved = headTree !== capture.tree;
  if (preserved) {
    await commitTree(shadow, capture.tree, { ...request.meta, reason: 'pre-restore' }, head);
  }
  await shadow.git(['read-tree', '-u', '--reset', request.targetTree]);
  return preserved;
}

/** `git diff --stat` from the checkpoint's tree to the current files. */
export async function diffSinceCheckpoint(
  shadow: Shadow,
  config: CheckpointConfig,
  targetTree: string,
): Promise<string> {
  const capture = await captureTree(shadow, config);
  if (capture.kind === 'too-many') {
    throw new Error(`${String(capture.count)} files exceed maxFiles (${String(config.maxFiles)})`);
  }
  return shadow.git(['diff', '--stat', targetTree, capture.tree]);
}
