import { describe, expect, it } from 'vitest';

import { filterOutput, mergeOutput } from '../src/filter.ts';

describe('filterOutput', () => {
  it('keeps failures with context and the last lines, within 4KB', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `line ${String(i)} ok`);
    for (const at of [100, 700, 1300]) {
      lines[at] = `FAIL test ${String(at)}`;
    }
    const out = filterOutput({ output: lines.join('\n'), outputLines: 40 });
    for (const at of [100, 700, 1300]) {
      expect(out).toContain(`FAIL test ${String(at)}`);
      expect(out).toContain(`line ${String(at - 2)} ok`);
      expect(out).toContain(`line ${String(at + 2)} ok`);
    }
    expect(out).toContain('line 1999 ok');
    expect(out).toContain('line 1960 ok');
    expect(out).not.toContain('line 1959 ok');
    expect(out).toContain('lines omitted');
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(4096);
  });

  it('cuts the middle when the selection exceeds the cap', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `src/a.ts:${String(i + 1)}:1 error TS${String(i)}`);
    const out = filterOutput({ output: lines.join('\n'), outputLines: 40 });
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(4096);
    expect(out).toMatch(/\[… \d+ lines omitted …\]/u);
    expect(out).toContain('error TS0');
    expect(out).toContain('error TS299');
  });

  it('strips ANSI sequences and carriage-return progress lines', () => {
    const output = '\u001B[31merror\u001B[0m: bad\nprogress 10%\rprogress 50%\rprogress 100%\ndone\r\nend';
    const out = filterOutput({ output, outputLines: 40 });
    expect(out).toBe('error: bad\nprogress 100%\ndone\nend');
    expect(out).not.toContain('\r');
    expect(out).not.toContain('\u001B');
  });

  it('removes repeated lines', () => {
    const out = filterOutput({ output: 'same warning text\nsame warning text\nother', outputLines: 40 });
    expect(out).toBe('same warning text\nother');
  });

  it('returns an empty string for empty output', () => {
    expect(filterOutput({ output: '', outputLines: 40 })).toBe('');
  });
});

describe('mergeOutput', () => {
  it('joins stdout and stderr on a line break', () => {
    expect(mergeOutput('a', 'b')).toBe('a\nb');
    expect(mergeOutput('a\n', 'b')).toBe('a\nb');
    expect(mergeOutput('', 'b')).toBe('b');
  });
});
