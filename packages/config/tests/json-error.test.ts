import { describe, expect, it } from 'vite-plus/test';
import { locateJsonError } from '../src/json-error.ts';

describe('locateJsonError', () => {
  it.each([
    ['a trailing comma', '{\n  "a": {"b": "x",}\n}\n', 2, 18],
    ['an unclosed string', '{\n  "a": "x\n}', 2, 10],
    ['a bad escape', String.raw`{"a": "\q"}`, 1, 9],
    ['a bad unicode escape', String.raw`{"a": "\u12G4"}`, 1, 9],
    ['a missing colon', '{\n"a" 1}', 2, 5],
    ['text after the value', '{}\n  x', 2, 3],
  ])('locates %s', (_label, text, line, column) => {
    expect(locateJsonError(text)).toMatchObject({ line, column });
  });

  it('skips a leading byte-order mark instead of reporting it', () => {
    // The mark is part of the text, so it counts as column 1.
    expect(locateJsonError('\uFEFF{"a": 1,}')).toMatchObject({
      line: 1,
      column: 10,
    });
  });

  it('returns the end of the text when it finds no error', () => {
    const text = '{"a": [1, 2]}\n';
    expect(locateJsonError(text)).toEqual({
      offset: text.length,
      line: 2,
      column: 1,
    });
  });
});
