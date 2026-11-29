/* oxlint-disable unicorn/no-null -- commit metadata uses a null entry id */
import { describe, expect, it } from 'vitest';

import {
  buildItems,
  countSnapshots,
  findItem,
  formatClock,
  formatItem,
  listHeader,
  newestDiffering,
} from '../src/list.ts';
import type { SnapshotRecord } from '../src/list.ts';
import { encodeMeta } from '../src/summary.ts';
import type { Reason } from '../src/summary.ts';

function record(tree: string, turn: number, reason: Reason = 'auto', session = 's1'): SnapshotRecord {
  return {
    commit: `c-${tree}`,
    tree,
    time: 1_700_000_000 + turn * 60,
    message: encodeMeta({ session, turn, entryId: null, reason }),
  };
}

const chain = [record('t1', 1), record('t2', 2), record('t3', 3, 'pre-restore'), record('t4', 4, 'manual')];
const notes = new Map([
  ['t1', { prompt: 'fix the parser', files: 3 }],
  ['t2', { prompt: 'x'.repeat(80), files: 1 }],
]);

describe('buildItems', () => {
  it('numbers from the oldest and lists the newest first', () => {
    const items = buildItems(chain, notes);
    expect(items.map((item) => item.n)).toStrictEqual([4, 3, 2, 1]);
    expect(items.map((item) => item.tree)).toStrictEqual(['t4', 't3', 't2', 't1']);
  });

  it('labels snapshots that have no prompt', () => {
    const items = buildItems(chain, notes);
    expect(items.find((item) => item.n === 3)?.prompt).toBe('before restore');
    expect(items.find((item) => item.n === 4)?.prompt).toBe('manual snapshot');
  });
});

describe('formatItem', () => {
  it('formats [n] time turn prompt files', () => {
    const first = buildItems(chain, notes).find((item) => item.n === 1);
    expect(first).toBeDefined();
    expect(formatItem(first as NonNullable<typeof first>)).toBe(
      `[1] ${formatClock(1_700_000_060)} turn 1 · fix the parser · 3 files`,
    );
  });

  it('cuts the prompt at 50 characters', () => {
    const second = buildItems(chain, notes).find((item) => item.n === 2);
    const line = formatItem(second as NonNullable<typeof second>);
    expect(line).toContain(` · ${'x'.repeat(49)}… · 1 files`);
  });

  it('shows ? when the file count is unknown', () => {
    const fourth = buildItems(chain, notes).find((item) => item.n === 4);
    expect(formatItem(fourth as NonNullable<typeof fourth>)).toMatch(/ · \? files$/u);
  });

  it('pads the clock', () => {
    // Local time, so the expectation does not depend on the machine's timezone.
    expect(formatClock(new Date(2024, 0, 2, 3, 4).getTime() / 1000)).toBe('03:04');
  });
});

describe('selection', () => {
  const items = buildItems(chain, notes);

  it('counts only this session auto and manual snapshots', () => {
    expect(countSnapshots(items, 's1')).toBe(3);
    expect(countSnapshots(items, 'other')).toBe(0);
  });

  it('picks the newest snapshot whose tree differs', () => {
    expect(newestDiffering(items, 't4')?.tree).toBe('t3');
    expect(newestDiffering(items, 'tX')?.tree).toBe('t4');
    const single = buildItems([record('t1', 1)], notes);
    expect(newestDiffering(single, 't1')).toBeUndefined();
  });

  it('finds an item by number', () => {
    expect(findItem(items, ' 2 ')?.tree).toBe('t2');
    expect(findItem(items, '9')).toBeUndefined();
    expect(findItem(items, 'two')).toBeUndefined();
  });

  it('words the header', () => {
    expect(listHeader(3, '1.0 MB')).toBe('Checkpoints: 3 · 1.0 MB on disk');
  });
});
