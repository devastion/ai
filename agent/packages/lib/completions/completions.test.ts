import { describe, expect, it } from 'vitest';

import { completeSubcommands } from './index.ts';

const ITEMS = [{ value: 'on', description: 'Enable' }, { value: 'off' }, { value: 'run' }];

describe('completeSubcommands', () => {
  it('lists every subcommand for an empty prefix', () => {
    expect(completeSubcommands(ITEMS, '')?.map((item) => item.value)).toStrictEqual(['on', 'off', 'run']);
  });

  it('filters by prefix and keeps the description', () => {
    expect(completeSubcommands(ITEMS, 'on')).toStrictEqual([{ value: 'on', label: 'on', description: 'Enable' }]);
  });

  it('returns null after a space or without a match', () => {
    expect(completeSubcommands(ITEMS, 'on ')).toBeNull();
    expect(completeSubcommands(ITEMS, 'x')).toBeNull();
  });
});
