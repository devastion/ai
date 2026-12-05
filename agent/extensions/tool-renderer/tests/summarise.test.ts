import { describe, expect, it } from 'vitest';

import { diffCounts, resultText, summarise } from '../src/summarise.ts';

function textResult(text: string, details?: unknown): { content: unknown[]; details?: unknown } {
  return { content: [{ type: 'text', text }], details };
}

describe('summarise bash', () => {
  // Wording from node_modules/@earendil-works/pi-coding-agent/dist/core/tools/bash.js.
  it('parses the exit code from the status line', () => {
    const result = textResult('boom\n\nCommand exited with code 1');

    expect(summarise('bash', result, {}, true)).toStrictEqual({ text: 'exit 1', tone: 'error' });
  });

  it('shows error, never a guessed code, when none parses', () => {
    const timed = textResult('out\n\nCommand timed out after 5 seconds');

    expect(summarise('bash', timed, {}, true)).toStrictEqual({ text: 'error', tone: 'error' });

    const aborted = textResult('Command aborted');

    expect(summarise('bash', aborted, {}, true)).toStrictEqual({ text: 'error', tone: 'error' });
  });

  it('reports exit 0 on success', () => {
    expect(summarise('bash', textResult('ok'), {}, false)).toStrictEqual({
      text: 'exit 0',
      tone: 'success',
    });
  });
});

describe('summarise read', () => {
  it('counts lines', () => {
    const text = Array.from({ length: 200 }, (_, index) => `line ${String(index)}`).join('\n');

    expect(summarise('read', textResult(text), {}, false).text).toBe('200 lines');
  });

  it('marks truncation from details', () => {
    const details = { truncation: { truncated: true, outputLines: 2000 } };
    const result = textResult('x\n\n[Truncated: showing 2000 of 9000 lines (2000 line limit)]', details);

    expect(summarise('read', result, {}, false).text).toBe('2000 lines (truncated)');
  });

  it('reports an image', () => {
    const result = { content: [{ type: 'image', data: '', mimeType: 'image/png' }] };

    expect(summarise('read', result, {}, false).text).toBe('image');
  });
});

describe('summarise edit and write', () => {
  it('counts diff lines', () => {
    const diff = ' 1 keep\n+ 2 a\n+ 3 b\n+ 4 c\n- 5 gone\n 6 keep';

    expect(summarise('edit', textResult('ok', { diff }), {}, false).text).toBe('+3 −1');
    expect(diffCounts({})).toBeUndefined();
  });

  it('counts written lines from the arguments', () => {
    expect(summarise('write', textResult('ok'), { content: 'a\nb\nc\n' }, false).text).toBe('wrote 3 lines');
  });
});

describe('summarise search tools', () => {
  it('counts grep matches and files', () => {
    const text = ['a.ts:1: x', 'a.ts-2- ctx', 'a.ts:9: x', 'b.ts:3: x', 'c.ts:3: x', 'd.ts:4: x'].join('\n');

    expect(summarise('grep', textResult(text), {}, false).text).toBe('5 matches in 4 files');
    expect(summarise('grep', textResult('No matches found'), {}, false).text).toBe('0 matches');
  });

  it('counts find paths and ls entries, ignoring notices', () => {
    const find = textResult('a\nb\n\n[1000 results limit reached]');

    expect(summarise('find', find, {}, false).text).toBe('2 paths');
    expect(summarise('ls', textResult('(empty directory)'), {}, false).text).toBe('0 entries');
    expect(summarise('ls', textResult('a/\nb'), {}, false).text).toBe('2 entries');
  });
});

describe('summarise errors', () => {
  it('uses the first line of a tool error in error tone', () => {
    expect(summarise('read', textResult('\nENOENT: no such file\nmore'), {}, true)).toStrictEqual({
      text: 'ENOENT: no such file',
      tone: 'error',
    });
  });

  it('survives a result without content', () => {
    expect(resultText({})).toBe('');
    expect(summarise('grep', {}, undefined, false).text).toBe('0 matches in 0 files');
  });
});
