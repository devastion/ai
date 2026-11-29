/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be -- booleans are asserted strictly with toStrictEqual, per AGENTS.md */
import { describe, expect, it } from 'vitest';

import { formatDuration, formatFailure, formatNoReport, formatReport, formatSummary } from '../src/format.ts';
import type { Failure } from '../src/types.ts';

function failure(overrides: Partial<Failure> = {}): Failure {
  return {
    file: 'src/a.test.ts',
    line: 7,
    name: 'a › b',
    title: 'b',
    fullName: 'a b',
    message: 'boom',
    frames: [],
    loadError: false,
    ...overrides,
  };
}

const SUMMARY = { failed: 3, passed: 120, skipped: 2, durationMs: 12_340 };

describe('formatSummary', () => {
  it('lists failed, passed and skipped with the duration', () => {
    expect(formatSummary('vitest', SUMMARY)).toBe('vitest · 3 failed · 120 passed · 2 skipped · 12.3s');
  });

  it('omits zero failed and zero skipped', () => {
    expect(formatSummary('jest', { failed: 0, passed: 5, skipped: 0, durationMs: 400 })).toBe('jest · 5 passed · 0.4s');
  });

  it('formats the duration with one decimal and a point', () => {
    expect(formatDuration(12_300)).toBe('12.3s');
  });
});

describe('formatFailure', () => {
  it('prints path:line, name, message and at most the given frames', () => {
    const text = formatFailure(failure({ frames: ['src/a.ts:1:2', 'src/b.ts:3:4'] }), 8);
    expect(text).toBe('FAIL src/a.test.ts:7 a › b\n  boom\n  at src/a.ts:1:2\n  at src/b.ts:3:4');
  });

  it('keeps the first messageLines lines and marks the cut', () => {
    const message = Array.from({ length: 10 }, (_, i) => `line ${String(i)}`).join('\n');
    const lines = formatFailure(failure({ message }), 8).split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[8]).toBe('  line 7');
    expect(lines[9]).toBe('  …');
  });

  it('omits the line number when there is none and strips ANSI', () => {
    const text = formatFailure(failure({ line: undefined, message: '\u001B[31mred\u001B[39m' }), 8);
    expect(text).toBe('FAIL src/a.test.ts a › b\n  red');
  });
});

describe('formatReport', () => {
  it('gives the summary only when nothing failed', () => {
    const summary = { failed: 0, passed: 2, skipped: 0, durationMs: 100 };
    const text = formatReport({
      runner: 'node',
      summary,
      failures: [],
      reportPaths: ['/r'],
      maxFailures: 20,
      messageLines: 8,
    });
    expect(text).toBe('node · 2 passed · 0.1s');
  });

  it('caps the failures and points at the full report', () => {
    const failures = Array.from({ length: 22 }, (_, i) => failure({ name: `t${String(i)}` }));
    const text = formatReport({
      runner: 'vitest',
      summary: SUMMARY,
      failures,
      reportPaths: ['/r.json'],
      maxFailures: 20,
      messageLines: 8,
    });
    expect(text.match(/^FAIL /gmu)).toHaveLength(20);
    expect(text.endsWith('2 more failures; full report: /r.json')).toStrictEqual(true);
  });
});

describe('formatNoReport', () => {
  it('keeps the last 40 ANSI-stripped lines and the reason', () => {
    const output = Array.from({ length: 50 }, (_, i) => `\u001B[1mline ${String(i)}\u001B[22m`).join('\n');
    const lines = formatNoReport(output, 'exit 1').split('\n');
    expect(lines).toHaveLength(41);
    expect(lines[0]).toBe('line 10');
    expect(lines.at(-1)).toBe('no report produced (exit 1)');
  });

  it('gives only the reason when there was no output', () => {
    expect(formatNoReport('', 'timed out after 5s')).toBe('no report produced (timed out after 5s)');
  });
});
