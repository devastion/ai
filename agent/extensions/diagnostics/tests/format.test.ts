/* oxlint-disable eslint/func-style -- the `diag` fixture builder is a small arrow with defaults */
import { describe, expect, it } from 'vitest';

import type { Diagnostic } from '../src/diagnostic.ts';
import { DEFAULT_LIMITS, formatBlocks } from '../src/format.ts';

function d(i: number, file = 'src/a.ts', message = `problem ${i}`): Diagnostic {
  return { checker: 'tsc', file, line: i, col: 1, severity: 'error', code: 'TS1', message };
}

const many = (n: number, file = 'src/a.ts', message?: string): Diagnostic[] =>
  Array.from({ length: n }, (_, i) => d(i + 1, file, message));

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

  it('renders status blocks', () => {
    const text = formatBlocks([
      { kind: 'status', checker: 'tsc', status: 'pending', text: '' },
      { kind: 'status', checker: 'ruff', status: 'timeout', text: 'Not checked: ruff exceeded 15 s.' },
    ]);
    expect(text).toContain('<diagnostics checker="tsc" status="pending"/>');
    expect(text).toContain('status="timeout">Not checked: ruff exceeded 15 s.</diagnostics>');
  });
});
