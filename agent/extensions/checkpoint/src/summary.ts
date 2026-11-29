import { isRecord } from '@devastion/pi-lib';

export type Reason = 'auto' | 'pre-restore' | 'manual';

export type CommitMeta = {
  readonly session: string;
  readonly turn: number;
  readonly entryId: string | null;
  readonly reason: Reason;
};

export function encodeMeta(meta: CommitMeta): string {
  return JSON.stringify({
    session: meta.session,
    turn: meta.turn,
    entryId: meta.entryId,
    reason: meta.reason,
  });
}

function isReason(value: unknown): value is Reason {
  return value === 'auto' || value === 'pre-restore' || value === 'manual';
}

/** The metadata in a commit message, or `undefined` for a message this extension did not write. */
export function parseMeta(message: string): CommitMeta | undefined {
  let json: unknown;
  try {
    json = JSON.parse(message);
  } catch {
    return undefined;
  }
  if (!isRecord(json)) {
    return undefined;
  }
  const { session, turn, entryId, reason } = json;
  if (
    typeof session !== 'string' ||
    typeof turn !== 'number' ||
    !isReason(reason) ||
    (typeof entryId !== 'string' && entryId !== null)
  ) {
    return undefined;
  }
  return { session, turn, entryId, reason };
}

export type Counts = {
  readonly modified: number;
  readonly restored: number;
  readonly deleted: number;
};

/**
 * Counts `git diff-tree -r --name-status` lines for a restore from the current files to a target:
 * a file only in the target comes back (`A`), one only in the current files goes (`D`).
 */
export function countNameStatus(output: string): Counts {
  let modified = 0;
  let restored = 0;
  let deleted = 0;
  for (const line of output.split('\n')) {
    const status = line.charAt(0);
    if (status === 'A') {
      restored += 1;
    } else if (status === 'D') {
      deleted += 1;
    } else if (status !== '') {
      modified += 1;
    }
  }
  return { modified, restored, deleted };
}

export function describeCounts(counts: Counts): string {
  return `${String(counts.modified)} modified, ${String(counts.restored)} restored, ${String(counts.deleted)} deleted`;
}

export function confirmText(counts: Counts): string {
  return `${describeCounts(counts)}. Your git repo, branches and index are not touched. /undo reverts this.`;
}

export const DIFF_LINE_LIMIT = 40;

/** Keeps the first `limit` lines and says how many were cut. */
export function limitLines(text: string, limit = DIFF_LINE_LIMIT): string {
  const lines = text
    .split('\n')
    .filter((line, index, all) => line !== '' || index < all.length - 1);
  if (lines.length <= limit) {
    return lines.join('\n');
  }
  return [...lines.slice(0, limit), `… ${String(lines.length - limit)} more lines`].join('\n');
}

export function formatDiff(stat: string, skipped: readonly string[]): string {
  const body = stat.trim() === '' ? 'No differences from the current files.' : limitLines(stat);
  const extra = skipped.map((path) => `${path}  skipped (size)`);
  return [body, ...extra].join('\n');
}

const KIB = 1024;
const UNITS = ['KB', 'MB', 'GB'];

export function formatBytes(bytes: number): string {
  if (bytes < KIB) {
    return `${String(bytes)} B`;
  }
  let value = bytes / KIB;
  let unit = 0;
  while (value >= KIB && unit < UNITS.length - 1) {
    value /= KIB;
    unit += 1;
  }
  return `${value.toFixed(1)} ${UNITS[unit] ?? 'GB'}`;
}
