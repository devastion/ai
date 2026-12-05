import { describe, expect, it } from 'vitest';

import { fullJson, summaryLines } from '../src/render.ts';
import { beginRun, decideSettle, selectedFromBranch } from '../src/state.ts';

describe('summaryLines', () => {
  it('renders fields, numbered arrays, collapsed objects and cut strings', () => {
    const lines = summaryLines('s', {
      long: 'x'.repeat(130),
      n: 2,
      flag: false,
      nested: { a: 1 },
      list: ['a', { b: 1 }],
    });

    expect(lines).toStrictEqual([
      's',
      `long: ${'x'.repeat(120)}…`,
      'n: 2',
      'flag: false',
      'nested: {…}',
      'list:',
      '  1. a',
      '  2. {…}',
    ]);
  });

  it('handles a non-object value and pretty prints JSON', () => {
    expect(summaryLines('s', 'text')).toStrictEqual(['s', 'text']);
    expect(fullJson({ a: 1 })).toBe('{\n  "a": 1\n}');
  });
});

function entry(name: unknown): unknown {
  return { type: 'custom', customType: 'structured-output:schema', data: { name } };
}

describe('selectedFromBranch', () => {
  it('takes the newest entry, with a null name meaning off', () => {
    expect(selectedFromBranch([])).toBeUndefined();
    expect(selectedFromBranch([entry('a'), entry('b')])).toStrictEqual({ name: 'b' });
    expect(selectedFromBranch([entry('a'), entry(0)])).toStrictEqual({ name: undefined });
    expect(selectedFromBranch([entry('a'), { type: 'custom', customType: 'other' }])).toStrictEqual({
      name: 'a',
    });
  });
});

describe('decideSettle', () => {
  it('is ok with a result, remind once, then fail', () => {
    const run = beginRun('s');

    expect(decideSettle(run)).toBe('remind');

    run.reminded = true;

    expect(decideSettle(run)).toBe('fail');

    run.result = { value: {} };

    expect(decideSettle(run)).toBe('ok');
  });

  it('does not remind after three failed attempts', () => {
    const run = beginRun('s');
    run.attempts = 3;

    expect(decideSettle(run)).toBe('fail');
  });
});
