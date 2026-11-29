import { describe, expect, it } from 'vitest';

import { isCount, isPositive, isRecord, isSeconds, isStrings, orUndefined, readField } from './index.ts';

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

describe('isPositive', () => {
  it('accepts finite numbers above zero', () => {
    expect([0.5, 1, 0, -1, Infinity, Number.NaN, '1'].map((v: unknown) => isPositive(v))).toStrictEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('orUndefined', () => {
  it('keeps passing values and drops the rest', () => {
    const positiveInteger = orUndefined(isCount(1));
    expect([2, 0, 'x'].map((v: unknown) => positiveInteger(v))).toStrictEqual([2, undefined, undefined]);
  });
});

function read(raw: Record<string, unknown>): { value: number; warnings: string[] } {
  const warnings: string[] = [];
  const value = readField({
    raw,
    key: 'n',
    guard: isCount(0),
    expects: 'an integer >= 0',
    fallback: 7,
    warn: (message) => {
      warnings.push(message);
    },
    label: (key) => `demo: "${key}"`,
  });
  return { value, warnings };
}

describe('readField', () => {
  it('returns a valid value without a warning', () => {
    expect(read({ n: 3 })).toStrictEqual({ value: 3, warnings: [] });
  });

  it('falls back silently when the key is absent', () => {
    expect(read({})).toStrictEqual({ value: 7, warnings: [] });
  });

  it('warns and falls back on a wrong type', () => {
    expect(read({ n: 'x' })).toStrictEqual({
      value: 7,
      warnings: ['demo: "n" must be an integer >= 0; using 7'],
    });
  });
});
