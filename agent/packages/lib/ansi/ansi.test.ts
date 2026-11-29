import { describe, expect, it } from 'vitest';

import { stripAnsi } from './index.ts';

describe('stripAnsi', () => {
  it('drops colour, OSC and two-character sequences', () => {
    expect(stripAnsi('\u001B[31mred\u001B[0m')).toBe('red');
    expect(stripAnsi('\u001B]0;title\u0007text')).toBe('text');
    expect(stripAnsi('a\u001BMb')).toBe('ab');
  });

  it('leaves plain text unchanged', () => {
    expect(stripAnsi('plain [31m text')).toBe('plain [31m text');
  });
});
