import { createFakePiCore } from '@devastion/pi-lib/testing';
import { CombinedAutocompleteProvider } from '@earendil-works/pi-tui';
import type { AutocompleteProvider } from '@earendil-works/pi-tui';
import { describe, expect, it, vi } from 'vitest';

import registerGit from '../src/index.ts';

vi.mock(import('../src/issues.ts'), () => ({
  createIssues: () => () => Promise.resolve([{ value: '#12', label: '#12', description: 'Issue' }]),
}));

describe('issue provider composition', () => {
  it.each([
    ['#123', 2],
    ['fix #123 now', 6],
    ['#title', 3],
  ])('does not suggest inside a token: %s', async (line, cursor) => {
    const core = createFakePiCore();
    let provider: AutocompleteProvider = new CombinedAutocompleteProvider([], '.');
    const ctx = {
      mode: 'tui',
      ui: {
        addAutocompleteProvider: (wrap: (value: AutocompleteProvider) => AutocompleteProvider) => {
          provider = wrap(provider);
        },
      },
    };
    registerGit(core.api);
    await core.emit('session_start', {}, ctx);

    await expect(
      provider.getSuggestions([line], 0, cursor, { signal: new AbortController().signal }),
    ).resolves.toBeNull();
  });

  it('inserts the selected number without disturbing surrounding text', async () => {
    const core = createFakePiCore();
    let provider: AutocompleteProvider = new CombinedAutocompleteProvider([], '.');
    const ctx = {
      mode: 'tui',
      ui: {
        addAutocompleteProvider: (wrap: (value: AutocompleteProvider) => AutocompleteProvider) => {
          provider = wrap(provider);
        },
      },
    };
    registerGit(core.api);
    await core.emit('session_start', {}, ctx);
    const result = await provider.getSuggestions(['fix #1 now'], 0, 6, { signal: new AbortController().signal });

    expect(result?.prefix).toBe('#1');

    if (result === null) {
      throw new Error('Missing suggestions');
    }
    const [item] = result.items;
    if (item === undefined) {
      throw new Error('Missing issue');
    }

    expect(provider.applyCompletion(['fix #1 now'], 0, 6, item, result.prefix)).toStrictEqual({
      lines: ['fix #12 now'],
      cursorLine: 0,
      cursorCol: 7,
    });
  });
});
