import { describe, expect, it } from 'vitest';

import { isCount, isRecord, isSeconds, isStrings } from './index.ts';

describe('guards', () => {
  it('isRecord accepts objects only', () => {
    const nothing: unknown = JSON.parse('null');
    expect([{}, [], nothing, 'x'].map((v) => isRecord(v))).toStrictEqual([true, false, false, false]);
  });

  it('isStrings requires an array of strings', () => {
    expect([['a', 'b'], [], ['a', 1], 'a'].map((v: unknown) => isStrings(v))).toStrictEqual([true, true, false, false]);
  });

  it('isCount enforces integer and minimum', () => {
    const atLeastTwo = isCount(2);
    expect([2, 1, 2.5, '3'].map((v) => atLeastTwo(v))).toStrictEqual([true, false, false, false]);
  });

  it('isSeconds accepts finite non-negative numbers', () => {
    expect([0, 1.5, -1, Number.POSITIVE_INFINITY].map((v) => isSeconds(v))).toStrictEqual([true, true, false, false]);
  });
});
