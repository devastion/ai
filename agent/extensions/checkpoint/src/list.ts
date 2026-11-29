import { truncate } from '@devastion/pi-lib';

import { parseMeta } from './summary.ts';
import type { Reason } from './summary.ts';

export type SnapshotRecord = {
  readonly commit: string;
  readonly tree: string;
  /** Commit time in epoch seconds. */
  readonly time: number;
  readonly message: string;
};

/** What the session log knows about a snapshot, found by tree because retention rewrites commits. */
export type Annotation = {
  readonly prompt?: string;
  readonly files?: number;
  /** Files left out because of their size. */
  readonly skipped?: readonly string[];
};

export type ListItem = {
  readonly n: number;
  readonly commit: string;
  readonly tree: string;
  readonly time: number;
  readonly turn: number;
  readonly reason: Reason | 'unknown';
  readonly session: string | undefined;
  readonly prompt: string;
  readonly files: number | undefined;
};

const PROMPT_LIMIT = 50;
const PAD = 2;
const MS_PER_SECOND = 1000;
const DIGITS = /^\d+$/u;

function labelFor(reason: ListItem['reason'], prompt: string | undefined): string {
  if (reason === 'pre-restore') {
    return 'before restore';
  }
  if (prompt !== undefined && prompt !== '') {
    return prompt;
  }
  return reason === 'manual' ? 'manual snapshot' : '(no prompt)';
}

/** Numbers snapshots from the oldest (`1`) and returns them newest first. */
export function buildItems(
  oldestFirst: readonly SnapshotRecord[],
  annotations: ReadonlyMap<string, Annotation>,
): ListItem[] {
  return oldestFirst
    .map((record, index): ListItem => {
      const meta = parseMeta(record.message);
      const note = annotations.get(record.tree);
      const reason = meta?.reason ?? 'unknown';
      return {
        n: index + 1,
        commit: record.commit,
        tree: record.tree,
        time: record.time,
        turn: meta?.turn ?? 0,
        reason,
        session: meta?.session,
        prompt: labelFor(reason, note?.prompt),
        files: note?.files,
      };
    })
    .toReversed();
}

/** Snapshots that count towards the status: this session's auto and manual ones. */
export function countSnapshots(items: readonly ListItem[], sessionId: string): number {
  return items.filter(
    (item) => item.session === sessionId && (item.reason === 'auto' || item.reason === 'manual'),
  ).length;
}

export function formatClock(epochSeconds: number): string {
  const date = new Date(epochSeconds * MS_PER_SECOND);
  return `${String(date.getHours()).padStart(PAD, '0')}:${String(date.getMinutes()).padStart(PAD, '0')}`;
}

function shorten(text: string): string {
  const flat = text.replaceAll(/\s+/gu, ' ').trim();
  return truncate(flat, PROMPT_LIMIT);
}

/** `[n] <HH:mm> turn <t> · <prompt 50 chars> · <files> files` */
export function formatItem(item: ListItem): string {
  const files = item.files === undefined ? '?' : String(item.files);
  return `[${String(item.n)}] ${formatClock(item.time)} turn ${String(item.turn)} · ${shorten(item.prompt)} · ${files} files`;
}

export function listHeader(count: number, usage: string): string {
  return `Checkpoints: ${String(count)} · ${usage} on disk`;
}

/** The newest snapshot whose tree is not the current one. `items` is newest first. */
export function newestDiffering(
  items: readonly ListItem[],
  currentTree: string,
): ListItem | undefined {
  return items.find((item) => item.tree !== currentTree);
}

/** The item a user means by `n`: a positive integer in the argument text. */
export function findItem(items: readonly ListItem[], text: string): ListItem | undefined {
  const trimmed = text.trim();
  return DIGITS.test(trimmed) ? items.find((item) => item.n === Number(trimmed)) : undefined;
}
