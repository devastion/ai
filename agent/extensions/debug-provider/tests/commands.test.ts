import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

describe('debug-provider extension', () => {
  it('reports a cache miss with the first differing part in `last`', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('on --request');
    await h.request({ system: 'one', messages: [] });
    await h.stream({});
    await h.end({
      usage: { input: 10, output: 5, cacheRead: 900, cacheWrite: 0, totalTokens: 915, cost: { total: 0 } },
    });
    await h.request({ system: 'two', messages: [] });
    await h.stream({});
    await h.end({
      usage: { input: 1200, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 1205, cost: { total: 0 } },
    });
    await h.command('last');
    const text = h.notifications.at(-1)?.message ?? '';

    expect(text).toContain('Cache miss: the prompt prefix changed.');
    expect(text).toContain('system prompt');
  });

  it('reports status, path and usage hints', async () => {
    const h = createHarness();
    await h.emit('session_start');
    await h.command('status');

    expect(h.notifications.at(-1)?.message).toContain('debug-provider: off');

    await h.command('path');

    expect(h.notifications.at(-1)?.message).toBe(join(h.dir, 'sess-1'));

    await h.command('last');

    expect(h.notifications.at(-1)?.message).toContain('no captures');

    await h.command('bogus');

    expect(h.notifications.at(-1)?.type).toBe('warning');
    await expect(h.core.completions('debug-provider', 'o')).resolves.toMatchObject([{ value: 'on' }, { value: 'off' }]);
  });
});
