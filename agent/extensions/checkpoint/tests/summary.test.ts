/* oxlint-disable unicorn/no-null -- commit metadata uses a null entry id */
import { describe, expect, it } from 'vitest';

import {
  confirmText,
  countNameStatus,
  describeCounts,
  encodeMeta,
  formatBytes,
  formatDiff,
  limitLines,
  parseMeta,
} from '../src/summary.ts';

describe('commit metadata', () => {
  it('round-trips through JSON', () => {
    const meta = { session: 's1', turn: 2, entryId: 'e9', reason: 'auto' } as const;
    expect(parseMeta(encodeMeta(meta))).toStrictEqual(meta);
  });

  it('accepts a null entry id', () => {
    const meta = { session: 's1', turn: 0, entryId: null, reason: 'manual' } as const;
    expect(parseMeta(encodeMeta(meta))).toStrictEqual(meta);
  });

  it.each(['not json', '[]', '{"session":"s"}', '{"session":"s","turn":1,"entryId":null,"reason":"x"}'])(
    'rejects %s',
    (message) => {
      expect(parseMeta(message)).toBeUndefined();
    },
  );
});

describe('restore counts', () => {
  it('counts modified, restored (in the target only) and deleted (in the current files only)', () => {
    const counts = countNameStatus('M\ta.ts\nA\tb.ts\nD\tc.ts\nM\td.ts\nT\te.ts\n');
    expect(counts).toStrictEqual({ modified: 3, restored: 1, deleted: 1 });
    expect(describeCounts(counts)).toBe('3 modified, 1 restored, 1 deleted');
  });

  it('counts nothing for empty output', () => {
    expect(countNameStatus('')).toStrictEqual({ modified: 0, restored: 0, deleted: 0 });
  });

  it('words the confirmation', () => {
    expect(confirmText({ modified: 1, restored: 2, deleted: 3 })).toBe(
      '1 modified, 2 restored, 3 deleted. Your git repo, branches and index are not touched. /undo reverts this.',
    );
  });
});

describe('diff text', () => {
  it('keeps 40 lines and says how many were cut', () => {
    const text = Array.from({ length: 45 }, (_, index) => `line ${String(index)}`).join('\n');
    const lines = limitLines(`${text}\n`).split('\n');
    expect(lines).toHaveLength(41);
    expect(lines.at(-1)).toBe('… 5 more lines');
  });

  it('leaves short text alone', () => {
    expect(limitLines('a\nb\n')).toBe('a\nb');
  });

  it('lists files skipped for size', () => {
    expect(formatDiff(' a.ts | 2 +-\n', ['big.bin'])).toBe(' a.ts | 2 +-\nbig.bin  skipped (size)');
  });

  it('says so when nothing differs', () => {
    expect(formatDiff('', [])).toBe('No differences from the current files.');
  });
});

describe('formatBytes', () => {
  it.each([
    [512, '512 B'],
    [2048, '2.0 KB'],
    [5 * 1024 * 1024, '5.0 MB'],
  ])('formats %d', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
