/* oxlint-disable eslint/require-await, typescript/require-await, typescript/promise-function-async -- fakes of the async clipboard API resolve or reject without awaiting */
import { describe, expect, it } from 'vitest';

import { copy } from '../src/clipboard.ts';

describe('copy', () => {
  it('reports success', async () => {
    const seen: string[] = [];
    const result = await copy('hi', {
      copyToClipboard: async (text) => {
        seen.push(text);
      },
    });
    expect([result, seen]).toStrictEqual([{ ok: true }, ['hi']]);
  });

  it('maps an Error to its message', async () => {
    const result = await copy('hi', {
      copyToClipboard: async () => {
        throw new Error('xclip not installed');
      },
    });
    expect(result).toStrictEqual({ ok: false, reason: 'xclip not installed' });
  });

  it('stringifies a non-Error throw', async () => {
    const result = await copy('hi', {
      copyToClipboard: () => Promise.reject(new Error('boom')),
    });
    expect(result).toStrictEqual({ ok: false, reason: 'boom' });
  });
});
