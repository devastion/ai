import { describe, expect, it } from 'vitest';

import { formatDuration } from './index.ts';

describe('formatDuration', () => {
  it.each([
    [9, '9s'],
    [185, '3m 05s'],
    [4800, '1h 20m'],
  ])('formats %d s as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});
