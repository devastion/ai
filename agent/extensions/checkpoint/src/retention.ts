import type { SnapshotRecord } from './list.ts';

const SECONDS_PER_DAY = 86_400;

/** A commit to write again, with the original time and message and the same tree. */
export type RewriteStep = SnapshotRecord;

/**
 * The commits that survive trimming a chain to `keep`, oldest first. The caller writes them as a
 * new chain: the oldest has no parent, each next one has the one before it. `undefined` when the
 * chain is short enough already.
 */
export function planRewrite(
  oldestFirst: readonly SnapshotRecord[],
  keep: number,
): RewriteStep[] | undefined {
  if (oldestFirst.length <= keep) {
    return undefined;
  }
  return oldestFirst.slice(oldestFirst.length - keep);
}

export type SessionRef = {
  readonly sessionId: string;
  /** Commit time of the ref's tip in epoch seconds. */
  readonly time: number;
};

/** Sessions whose newest snapshot is older than `maxAgeDays`. The current session is never listed. */
export function staleSessions(
  refs: readonly SessionRef[],
  nowSeconds: number,
  maxAgeDays: number,
  currentSessionId: string,
): string[] {
  const cutoff = nowSeconds - maxAgeDays * SECONDS_PER_DAY;
  return refs
    .filter((ref) => ref.sessionId !== currentSessionId && ref.time < cutoff)
    .map((ref) => ref.sessionId);
}

/** At most one gc per day. */
export function gcDue(lastGcSeconds: number | undefined, nowSeconds: number): boolean {
  return lastGcSeconds === undefined || nowSeconds - lastGcSeconds >= SECONDS_PER_DAY;
}
