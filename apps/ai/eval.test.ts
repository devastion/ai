import { expect, test } from 'vitest';

import { parseCommand } from './eval.ts';

test('offline reports accept only saved run identifiers, not paths or live flags', () => {
  expect(parseCommand(['compare', 'old-1', 'new_2'])).toEqual({
    command: 'compare',
    target: 'old-1',
    candidate: 'new_2',
  });
  for (const args of [
    ['report', '../outside'],
    ['matrix', 'a/b'],
    ['compare', 'a'],
    ['report', 'a', '--model', 'test/offline'],
  ]) {
    expect(() => parseCommand(args)).toThrow();
  }
});
