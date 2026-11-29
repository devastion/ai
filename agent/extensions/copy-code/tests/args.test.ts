import { describe, expect, it } from 'vitest';

import { parseArgs } from '../src/args.ts';

describe('parseArgs', () => {
  it.each([
    ['', { kind: 'last' }],
    ['  last ', { kind: 'last' }],
    ['3', { kind: 'number', number: 3 }],
    ['list', { kind: 'list' }],
    ['x', { kind: 'error', text: 'Not a block number: x. Use /code, /code N or /code list.' }],
    ['-1', { kind: 'error', text: 'Not a block number: -1. Use /code, /code N or /code list.' }],
  ])('parses %j', (raw, expected) => {
    expect(parseArgs(raw)).toStrictEqual(expected);
  });
});
