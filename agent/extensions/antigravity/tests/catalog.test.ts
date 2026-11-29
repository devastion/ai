import { describe, expect, it } from 'vitest';

import { CATALOG_TTL_MS } from '../src/catalog.ts';
import { PROVIDER_ID } from '../src/meta.ts';
import { json } from './fake-net.ts';
import { createHarness } from './fake-pi.ts';

const REMOTE = { models: { 'gemini-remote-1': { displayName: 'Remote One', maxTokens: 100_000 } } };

describe('antigravity catalog', () => {
  it('case 8: a failed catalog refresh keeps the last good list', async () => {
    const h = await createHarness();
    await h.seed();
    h.net.route('fetchAvailableModels', () => json(200, REMOTE));
    const first = await h.models.refresh({ providers: [PROVIDER_ID], force: true });
    expect(first.errors.size).toBe(0);
    const good = h.models.getModels(PROVIDER_ID).map((model) => model.id);
    expect(good).toContain('gemini-remote-1');

    h.net.route('fetchAvailableModels', () => json(500, { error: { message: 'backend down' } }));
    const second = await h.models.refresh({ providers: [PROVIDER_ID], force: true });
    expect(second.errors.get(PROVIDER_ID)?.message).toContain('server error (500)');
    expect(h.models.getModels(PROVIDER_ID).map((model) => model.id)).toStrictEqual(good);
  });

  it('case 8: an empty remote list is a failure, not a replacement', async () => {
    const h = await createHarness();
    await h.seed();
    h.net.route('fetchAvailableModels', () => json(200, REMOTE));
    await h.models.refresh({ providers: [PROVIDER_ID], force: true });
    h.net.route('fetchAvailableModels', () => json(200, { models: {} }));
    const result = await h.models.refresh({ providers: [PROVIDER_ID], force: true });
    expect(result.errors.get(PROVIDER_ID)?.message).toContain('model list was empty');
    expect(h.models.getModels(PROVIDER_ID).map((model) => model.id)).toContain('gemini-remote-1');
  });

  it('does not fetch while the stored list is fresh, and fetches again after the TTL', async () => {
    const h = await createHarness();
    await h.seed();
    h.net.route('fetchAvailableModels', () => json(200, REMOTE));
    await h.models.refresh({ providers: [PROVIDER_ID] });
    await h.models.refresh({ providers: [PROVIDER_ID] });
    expect(h.net.callsTo('fetchAvailableModels')).toHaveLength(1);
    h.clock.now += CATALOG_TTL_MS + 1;
    await h.models.refresh({ providers: [PROVIDER_ID] });
    expect(h.net.callsTo('fetchAvailableModels')).toHaveLength(2);
  });

  it('does not fetch when nobody is logged in', async () => {
    const h = await createHarness();
    await h.models.refresh({ providers: [PROVIDER_ID], force: true });
    expect(h.net.calls).toHaveLength(0);
  });
});
