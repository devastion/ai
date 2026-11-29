import { describe, expect, it } from 'vitest';

import { formatDuration, truncate } from './index.ts';

describe('formatDuration', () => {
  it.each([
    [9, '9s'],
    [185, '3m 05s'],
    [4800, '1h 20m'],
  ])('formats %d s as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});

describe('truncate', () => {
  it('cuts with an ellipsis and keeps short text', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
    expect(truncate('abcd', 4)).toBe('abcd');
  });

  it('counts code points, not UTF-16 units', () => {
    expect(truncate('😀😀😀', 2)).toBe('😀…');
    expect(truncate('😀😀', 2)).toBe('😀😀');
  });
});
