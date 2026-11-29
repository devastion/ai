import type { RegistryLike } from '../src/tiers.ts';
import type { Preset, PresetEntry } from '../src/types.ts';

export function makePreset(provider: string, overrides: Partial<Preset> = {}): Preset {
  return {
    description: `${provider} models`,
    main: { tier: 'strong', thinking: 'high' },
    tiers: {
      strong: { provider, model: 'big' },
      mid: { provider, model: 'medium' },
      cheap: { provider, model: 'small' },
    },
    ...overrides,
  };
}

export function makeEntry(name: string, overrides: Partial<Preset> = {}): PresetEntry {
  return { name, preset: makePreset(name, overrides), source: 'global' };
}

/** Models are `provider/id` strings; `authed` lists the providers with credentials. */
export function fakeRegistry(known: readonly string[], authed: readonly string[]): RegistryLike<string> {
  return {
    find: (provider, model) => (known.includes(`${provider}/${model}`) ? `${provider}/${model}` : undefined),
    hasConfiguredAuth: (model) => authed.includes(model.split('/')[0] ?? ''),
  };
}

export const ALL_MODELS = ['a/big', 'a/medium', 'a/small', 'b/big', 'b/medium', 'b/small'] as const;
