import { describe, expect, it } from 'vite-plus/test';
import { deepEqual, deepMerge, parseJson } from '../src/merge.ts';
import type { JsonObject } from '../src/merge.ts';

describe('deepMerge', () => {
  it('does not change its inputs', () => {
    const base: JsonObject = { a: { b: 1 }, list: [1] };
    const override: JsonObject = { a: { c: 2 }, list: [2] };
    const result = deepMerge(base, override);
    expect(result).toEqual({ a: { b: 1, c: 2 }, list: [2] });
    expect(base).toEqual({ a: { b: 1 }, list: [1] });
    expect(override).toEqual({ a: { c: 2 }, list: [2] });
  });

  it('returns a copy of base when there is no override', () => {
    const base: JsonObject = { a: { b: 1 } };
    const result = deepMerge(base, undefined);
    expect(result).toEqual(base);
    expect(result).not.toBe(base);
  });

  it('lets the override win when either side is not an object', () => {
    expect(deepMerge({ a: { b: 1 } }, { a: 'flat' })).toEqual({ a: 'flat' });
    expect(deepMerge({ a: 'flat' }, { a: { b: 1 } })).toEqual({ a: { b: 1 } });
    expect(deepMerge({ a: { b: 1 } }, { a: [1] })).toEqual({ a: [1] });
    expect(deepMerge({ a: 1 }, { a: null })).toEqual({ a: null });
  });
});

describe('deepEqual', () => {
  it('ignores key order', () => {
    expect(
      deepEqual({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }),
    ).toBe(true);
  });

  it('treats different key sets as unequal', () => {
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(deepEqual({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(deepEqual({ a: 1 }, { b: 1 })).toBe(false);
  });

  it('compares arrays by order and length', () => {
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual([1], [1, 1])).toBe(false);
  });

  it('distinguishes an array from an object', () => {
    expect(deepEqual([], {})).toBe(false);
  });
});

describe('parseJson', () => {
  it('parses JSON values', () => {
    expect(parseJson('{"a": [1, "x", null, true]}')).toEqual({
      a: [1, 'x', null, true],
    });
  });

  it('rejects numbers that are not finite', () => {
    expect(() => parseJson('1e999')).toThrow(SyntaxError);
    expect(() => parseJson('{"a": [-1e999]}')).toThrow(SyntaxError);
  });

  it('throws a SyntaxError on invalid JSON', () => {
    expect(() => parseJson('{"a": NaN}')).toThrow(SyntaxError);
  });
});
