import { describe, expect, it } from 'vitest';

import { createLineSplitter } from '../src/jsonl.ts';

function split(chunks: readonly Uint8Array[]): string[] {
  const lines: string[] = [];
  const splitter = createLineSplitter((line) => {
    lines.push(line);
  });
  for (const chunk of chunks) {
    splitter.push(chunk);
  }
  splitter.end();
  return lines;
}

function enc(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

describe('jsonl', () => {
  it('splits on LF and strips CR', () => {
    expect(split([enc('{"a":1}\r\n{"b":2}\n')])).toStrictEqual(['{"a":1}', '{"b":2}']);
  });

  it('#16 U+2028 / U+2029 inside a record do not split it', () => {
    const line = JSON.stringify({ text: 'a\u2028b\u2029c' });
    const lines = split([enc(`${line}\n`)]);

    expect(lines).toHaveLength(1);
    expect((JSON.parse(lines.join('')) as { text: string }).text).toBe('a\u2028b\u2029c');
  });

  it('multi-byte characters split across chunks are decoded once', () => {
    const bytes = enc('{"t":"€"}\n');
    // inside the 3-byte euro sign
    const cut = bytes.indexOf(226) + 1;

    expect(split([bytes.subarray(0, cut), bytes.subarray(cut)])).toStrictEqual(['{"t":"€"}']);
  });

  it('flushes a final record without trailing LF; skips blank lines', () => {
    expect(split([enc('\n{"a":1}\n\n{"b"'), enc(':2}')])).toStrictEqual(['{"a":1}', '{"b":2}']);
  });
});
