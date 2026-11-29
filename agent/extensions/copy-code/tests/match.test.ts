import { describe, expect, it } from 'vitest';

import { lookupFirst, stripAnsi } from '../src/match.ts';

const ESC = String.fromCodePoint(27);
const numbering = {
  firstByText: new Map([['A', 1]]),
  firstByMessage: new Map([['m2', new Map([['A', 7]])]]),
};

describe('lookupFirst', () => {
  it('prefers the message id lookup', () => {
    expect(lookupFirst(numbering, 'A', 'm2')).toBe(7);
  });

  it('falls back to the text when the id is unknown or missing', () => {
    expect([lookupFirst(numbering, 'A', 'other'), lookupFirst(numbering, 'A', '')]).toStrictEqual([1, 1]);
  });

  it('matches coloured text after stripping ANSI', () => {
    expect(lookupFirst(numbering, `${ESC}[32mA${ESC}[0m`, '')).toBe(1);
  });

  it('returns undefined for unknown text', () => {
    expect(lookupFirst(numbering, 'B', 'm2')).toBeUndefined();
  });
});

describe('stripAnsi', () => {
  it('removes colour codes only', () => {
    expect(stripAnsi(`${ESC}[1;31mred${ESC}[0m plain`)).toBe('red plain');
  });
});
