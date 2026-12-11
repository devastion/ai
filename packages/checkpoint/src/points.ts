export const CHECKPOINT_ENTRY = 'checkpoint';

export type Entry = {
  id: string;
  parentId: string | null;
  type: string;
  customType?: string;
  data?: unknown;
};

export type ForkPosition = 'before' | 'at';

function isCheckpointData(
  value: unknown,
): value is { entryId: string; commit: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'entryId' in value &&
    typeof value.entryId === 'string' &&
    'commit' in value &&
    typeof value.commit === 'string'
  );
}

export function checkpointsOf(
  entries: ReadonlyArray<Entry>,
): Map<string, string> {
  const checkpoints = new Map<string, string>();
  for (const entry of entries) {
    if (
      entry.type === 'custom' &&
      entry.customType === CHECKPOINT_ENTRY &&
      isCheckpointData(entry.data)
    ) {
      checkpoints.set(entry.data.entryId, entry.data.commit);
    }
  }
  return checkpoints;
}

export function restorePoint(
  getEntry: (id: string) => Entry | undefined,
  leafId: string | null,
  checkpoints: Map<string, string>,
): string | undefined {
  let id = leafId;
  while (id !== null) {
    const commit = checkpoints.get(id);
    if (commit !== undefined) {
      return commit;
    }
    id = getEntry(id)?.parentId ?? null;
  }
  return undefined;
}

export function forkLeaf(
  getEntry: (id: string) => Entry | undefined,
  entryId: string,
  position: ForkPosition,
): string | null {
  if (position === 'at') {
    return entryId;
  }
  return getEntry(entryId)?.parentId ?? null;
}
