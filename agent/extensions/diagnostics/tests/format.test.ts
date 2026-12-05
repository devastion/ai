/* oxlint-disable eslint/func-style -- the `diag` fixture builder is a small arrow with defaults */
import { describe, expect, it } from 'vitest';

import type { Diagnostic } from '../src/diagnostic.ts';
import { DEFAULT_LIMITS, formatBlocks } from '../src/format.ts';

function d(i: number, file = 'src/a.ts', message = `problem ${i}`): Diagnostic {
  return { checker: 'tsc', file, line: i, col: 1, severity: 'error', code: 'TS1', message };
}

const many = (n: number, file = 'src/a.ts', message?: string): Diagnostic[] =>
  Array.from({ length: n }, (_, i) => d(i + 1, file, message));

function item(head: string, file: string, message: string, shown: number): string {
  const lines = Array.from({ length: shown }, (_, i) => `${file}:${i + 1}:1 error TS1 ${message}`);
  if (shown < 2) {
    lines.push(`… ${2 - shown} more not shown.`);
  }
  return `${head} count="2"${shown < 2 ? ` shown="${shown}"` : ''}>\n${lines.join('\n')}\n</diagnostics>`;
}

function expected(counts: number[]): string {
  return [
    item('<diagnostics checker="t&amp;c" file="雪.ts"', '雪.ts', '😀', counts[0] ?? 0),
    item('<diagnostics checker="t&amp;c" scope="all"', '界.ts', 'é', counts[1] ?? 0),
    '<diagnostics checker="t&amp;c" status="failed">⚠️</diagnostics>',
    item('<diagnostics checker="t&amp;c" scope="all"', '🦊.ts', '雪', counts[2] ?? 0),
  ].join('\n');
}

describe('formatBlocks', () => {
  it('caps the edited file and reports the rest', () => {
    const text = formatBlocks([
      { kind: 'file', checker: 'tsc', file: 'src/a.ts', diagnostics: many(25), hadErrors: false },
    ]);

    expect(text.split('\n').filter((l) => l.startsWith('src/a.ts:'))).toHaveLength(20);
    expect(text).toContain('5 more not shown.');
    expect(text).toContain('count="25" shown="20"');
  });

  it('trims B before A and stays within 4 KB', () => {
    const long = 'x'.repeat(200);
    const a = many(20, 'src/a.ts', long);
    const b = many(20, 'src/b.ts', long);
    const text = formatBlocks([
      { kind: 'file', checker: 'tsc', file: 'src/a.ts', diagnostics: a, hadErrors: false },
      { kind: 'scope', checker: 'tsc', scope: 'new-elsewhere', diagnostics: b },
    ]);

    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(DEFAULT_LIMITS.maxBytes);

    const aLines = text.split('\n').filter((l) => l.startsWith('src/a.ts:')).length;
    const bLines = text.split('\n').filter((l) => l.startsWith('src/b.ts:')).length;

    expect(bLines).toBeLessThan(20);
    expect(aLines).toBeGreaterThan(bLines);
  });

  it('confirms a file that became clean', () => {
    expect(formatBlocks([{ kind: 'file', checker: 'tsc', file: 'src/a.ts', diagnostics: [], hadErrors: true }])).toBe(
      '<diagnostics checker="tsc" file="src/a.ts" count="0">clean</diagnostics>',
    );
  });

  it('says nothing about a file that stayed clean', () => {
    expect(formatBlocks([{ kind: 'file', checker: 'tsc', file: 'src/a.ts', diagnostics: [], hadErrors: false }])).toBe(
      '',
    );
  });

  it('collapses newlines, cuts long lines and orders by position', () => {
    const text = formatBlocks([
      {
        kind: 'file',
        checker: 'tsc',
        file: 'src/a.ts',
        diagnostics: [d(9, 'src/a.ts', 'a\n  b'), d(2, 'src/a.ts', 'y'.repeat(400))],
        hadErrors: false,
      },
    ]);
    const lines = text.split('\n');

    expect(lines[1]?.length).toBe(300);
    expect(lines[2]).toBe('src/a.ts:9:1 error TS1 a b');
  });

  it('preserves exact UTF-8 byte boundaries and last-first scope trimming', () => {
    const blocks = [
      { kind: 'file' as const, checker: 't&c', file: '雪.ts', diagnostics: many(2, '雪.ts', '😀'), hadErrors: false },
      { kind: 'scope' as const, checker: 't&c', scope: 'all' as const, diagnostics: many(2, '界.ts', 'é') },
      { kind: 'status' as const, checker: 't&c', status: 'failed' as const, text: '⚠️' },
      { kind: 'scope' as const, checker: 't&c', scope: 'all' as const, diagnostics: many(2, '🦊.ts', '雪') },
    ];
    const maximum = Buffer.byteLength(expected([2, 2, 2]));
    for (let maxBytes = 0; maxBytes <= maximum + 1; maxBytes++) {
      const counts = [2, 2, 2];
      let text = expected(counts);
      for (const index of [2, 1, 0]) {
        while (Buffer.byteLength(text) > maxBytes && (counts[index] ?? 0) > 0) {
          counts[index] = (counts[index] ?? 0) - 1;
          text = expected(counts);
        }
      }

      expect(formatBlocks(blocks, { ...DEFAULT_LIMITS, maxBytes })).toBe(text);
    }
  });

  it('renders status blocks', () => {
    const text = formatBlocks([
      { kind: 'status', checker: 'tsc', status: 'pending', text: '' },
      { kind: 'status', checker: 'ruff', status: 'timeout', text: 'Not checked: ruff exceeded 15 s.' },
    ]);

    expect(text).toContain('<diagnostics checker="tsc" status="pending"/>');
    expect(text).toContain('status="timeout">Not checked: ruff exceeded 15 s.</diagnostics>');
  });
});
