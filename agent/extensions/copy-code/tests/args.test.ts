import { describe, expect, it } from 'vitest';

import { parseArgs } from '../src/args.ts';

describe('parseArgs', () => {
  it.each([
    ['  last ', { kind: 'last' }],
    ['-1', { kind: 'error', text: 'Not a block number: -1. Use /code, /code N or /code list.' }],
  ])('parses %j', (raw, expected) => {
    expect(parseArgs(raw)).toStrictEqual(expected);
  });
});
