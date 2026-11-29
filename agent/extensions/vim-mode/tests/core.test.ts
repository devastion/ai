import { describe, expect, it } from 'vitest';

import {
  applyOperator,
  clampNormal,
  firstNonBlank,
  motion,
  offsetOf,
  operate,
  paste,
  posOf,
  rangeFromMotion,
  textObject,
} from '../src/core.ts';
import type { Doc } from '../src/core.ts';

function doc(lines: readonly string[], line = 0, col = 0): Doc {
  return { lines, cursor: { line, col } };
}

describe('offsets', () => {
  it('converts positions and offsets both ways', () => {
    const lines = ['ab', '', 'cde'];

    expect(offsetOf(lines, { line: 2, col: 1 })).toBe(5);
    expect(posOf(lines, 5)).toStrictEqual({ line: 2, col: 1 });
    expect(posOf(['ab', 'cd'], 99)).toStrictEqual({ line: 1, col: 2 });
  });

  it('clamps the Normal cursor onto a character', () => {
    expect(clampNormal(['ab'], { line: 0, col: 2 })).toStrictEqual({ line: 0, col: 1 });
    expect(firstNonBlank('  x')).toBe(2);
  });
});

describe('motion', () => {
  it('moves by words, ends and lines', () => {
    expect(motion('w', doc(['foo bar']), 1, false)?.to).toStrictEqual({ line: 0, col: 4 });
    expect(motion('e', doc(['foo bar']), 1, false)?.to).toStrictEqual({ line: 0, col: 2 });
    expect(motion('G', doc(['a', 'b', ' c']), undefined, false)?.to).toStrictEqual({
      line: 2,
      col: 1,
    });
  });

  it('stops an exclusive range at the end of the previous line', () => {
    const d = doc(['ab', 'cd'], 0, 1);

    expect(rangeFromMotion(d, { to: { line: 1, col: 0 }, kind: 'exclusive' })).toStrictEqual({
      kind: 'char',
      start: 1,
      end: 2,
    });
  });
});

describe('textObject', () => {
  it('selects iw and aw with trailing blanks, or leading ones at the end', () => {
    expect(textObject('i', 'w', doc(['foo bar baz'], 0, 5))).toStrictEqual({
      kind: 'char',
      start: 4,
      end: 7,
    });
    expect(textObject('a', 'w', doc(['foo bar baz'], 0, 5))).toStrictEqual({
      kind: 'char',
      start: 4,
      end: 8,
    });
    expect(textObject('a', 'w', doc(['foo bar'], 0, 5))).toStrictEqual({
      kind: 'char',
      start: 3,
      end: 7,
    });
  });

  it('skips escaped quotes', () => {
    // Quote cases whose source text was mangled use the Vim behaviour: a lone quote has no pair.
    const d = doc([String.raw`say "a\"b" now`], 0, 6);

    expect(textObject('i', '"', d)).toStrictEqual({ kind: 'char', start: 5, end: 9 });
    expect(textObject('i', '"', doc(['a x"y b'], 0, 4))).toBeUndefined();
  });

  it('prefers the pair around the cursor, else the first after it', () => {
    expect(textObject('i', '"', doc(['"a" "b"'], 0, 5))).toStrictEqual({
      kind: 'char',
      start: 5,
      end: 6,
    });
    expect(textObject('i', '"', doc(['x "a" "b"'], 0, 0))).toStrictEqual({
      kind: 'char',
      start: 3,
      end: 4,
    });
  });

  it('finds nesting-aware brackets across lines', () => {
    expect(textObject('i', 'b', doc(['f(a, (b), c)'], 0, 6))).toStrictEqual({
      kind: 'char',
      start: 6,
      end: 7,
    });
    expect(textObject('i', '(', doc(['x'], 0, 0))).toBeUndefined();
  });
});

describe('operate', () => {
  it('di( on an empty pair leaves the cursor on the closing char; ci( between', () => {
    const d = doc(['f()'], 0, 2);

    expect(operate('d', { type: 'textObject', scope: 'i', object: '(' }, d)).toMatchObject({
      lines: ['f()'],
      cursor: { line: 0, col: 2 },
    });
    expect(operate('c', { type: 'textObject', scope: 'i', object: '(' }, d)).toMatchObject({
      cursor: { line: 0, col: 2 },
      insert: true,
    });
  });

  it('leaves the buffer unchanged without a text object', () => {
    expect(operate('d', { type: 'textObject', scope: 'i', object: '"' }, doc(['abc']))).toBeUndefined();
  });

  it('dd on the only line leaves an empty one and cc keeps the indent', () => {
    expect(operate('d', { type: 'line' }, doc(['abc']))?.lines).toStrictEqual(['']);
    expect(operate('c', { type: 'line' }, doc(['  abc', 'x']))).toMatchObject({
      lines: ['  ', 'x'],
      cursor: { line: 0, col: 2 },
    });
  });

  it('counts lines for doubled operators and yanks without editing', () => {
    const result = operate('y', { type: 'line' }, doc(['a', 'b', 'c']), 2);

    expect(result?.register).toStrictEqual({ text: 'a\nb', linewise: true });
    expect(result?.lines).toStrictEqual(['a', 'b', 'c']);
  });

  it('cw acts as ce on a non-blank', () => {
    expect(operate('c', { type: 'motion', key: 'w' }, doc(['foo bar']))?.lines).toStrictEqual([' bar']);
  });
});

describe('paste', () => {
  it('pastes characters count times with the cursor on the last one', () => {
    const edit = applyOperator('d', doc(['abc']), { kind: 'char', start: 0, end: 1 });
    const pasted = paste(doc(edit.lines, 0, 0), { text: 'a', linewise: false }, false, 2);

    expect(pasted.lines).toStrictEqual(['baac']);
    expect(pasted.cursor).toStrictEqual({ line: 0, col: 2 });
  });

  it('pastes lines below or above with the cursor on the first pasted line', () => {
    const reg = { text: 'x', linewise: true };

    expect(paste(doc(['a', 'b']), reg, false, 1)).toMatchObject({
      lines: ['a', 'x', 'b'],
      cursor: { line: 1, col: 0 },
    });
    expect(paste(doc(['a', 'b'], 1), reg, true, 2)).toMatchObject({
      lines: ['a', 'x', 'x', 'b'],
      cursor: { line: 1, col: 0 },
    });
  });
});
