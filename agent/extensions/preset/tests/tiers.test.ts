import { describe, expect, it } from 'vitest';

import { applySpawnOverride, resolveTiers } from '../src/tiers.ts';
import { ALL_MODELS, fakeRegistry, makePreset } from './fixtures.ts';

describe('resolveTiers', () => {
  it('marks missing models and missing credentials', () => {
    const registry = fakeRegistry(['a/big', 'a/medium'], ['a']);
    const { map } = resolveTiers(makePreset('a'), registry);

    expect(map.strong).toMatchObject({ available: true });
    expect(map.cheap).toMatchObject({ available: false, reason: 'model not registered' });
    expect(resolveTiers(makePreset('a'), fakeRegistry(ALL_MODELS, [])).map.mid.reason).toBe('no credentials for a');
  });
});

describe('applySpawnOverride', () => {
  const { map } = resolveTiers(
    makePreset('a', { tiers: { ...makePreset('a').tiers, cheap: { provider: 'a', model: 'small', thinking: 'low' } } }),
    fakeRegistry(ALL_MODELS, ['a']),
  );

  it('fills model and thinking from the tier', () => {
    const input: Record<string, unknown> = { subagent_type: 'scout' };
    const changed = applySpawnOverride(input, 'cheap', map);

    expect({ changed, input }).toStrictEqual({
      changed: true,
      input: { subagent_type: 'scout', model: 'a/small', thinking: 'low' },
    });
  });

  it('keeps what the caller set', () => {
    const input: Record<string, unknown> = { model: 'x/y', thinking: 'max' };
    const changed = applySpawnOverride(input, 'cheap', map);

    expect({ changed, input }).toStrictEqual({ changed: false, input: { model: 'x/y', thinking: 'max' } });
  });

  it('leaves a resumed agent alone', () => {
    const input: Record<string, unknown> = { resume: 'abc' };
    const changed = applySpawnOverride(input, 'cheap', map);

    expect({ changed, input }).toStrictEqual({ changed: false, input: { resume: 'abc' } });
  });

  it('changes nothing for an unavailable tier', () => {
    const none = resolveTiers(makePreset('a'), fakeRegistry([], [])).map;
    const input: Record<string, unknown> = {};
    const changed = applySpawnOverride(input, 'mid', none);

    expect({ changed, input }).toStrictEqual({ changed: false, input: {} });
  });
});
