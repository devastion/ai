import { mapTiers } from './types.ts';
import type { Preset, ResolvedTier, Tier, TierMap } from './types.ts';

/** The part of pi's `ModelRegistry` that preset code needs. */
export type RegistryLike<M> = {
  readonly find: (provider: string, model: string) => M | undefined;
  readonly hasConfiguredAuth: (model: M) => boolean;
};

export function resolveTier<M>(
  tier: Preset['tiers'][Tier],
  registry: RegistryLike<M>,
): { readonly resolved: ResolvedTier; readonly model: M | undefined } {
  // oxlint-disable-next-line unicorn/no-array-callback-reference, unicorn/no-array-method-this-argument -- `find` is the model registry's lookup, not Array#find
  const model = registry.find(tier.provider, tier.model);
  if (model === undefined) {
    return { resolved: { ...tier, available: false, reason: 'model not registered' }, model };
  }
  if (!registry.hasConfiguredAuth(model)) {
    return {
      resolved: { ...tier, available: false, reason: `no credentials for ${tier.provider}` },
      model,
    };
  }
  return { resolved: { ...tier, available: true }, model };
}

export function resolveTiers<M>(
  preset: Preset,
  registry: RegistryLike<M>,
): { readonly map: TierMap; readonly models: Readonly<Record<Tier, M | undefined>> } {
  const results = mapTiers((tier) => resolveTier(preset.tiers[tier], registry));
  return {
    map: mapTiers((tier) => results[tier].resolved),
    models: mapTiers((tier) => results[tier].model),
  };
}

export function aliasTier(
  model: string,
  aliases: Readonly<Record<string, Tier>>,
): Tier | undefined {
  return Object.hasOwn(aliases, model) ? aliases[model] : undefined;
}

/**
 * Fills `model` (and `thinking`) of an `Agent` tool call from the tier map. The caller's own
 * values and resumed agents are left alone, and an unavailable tier changes nothing so the
 * subagent inherits the parent's model. Mutates `input`, as `tool_call` handlers do.
 */
export function applySpawnOverride(
  input: Record<string, unknown>,
  tier: Tier,
  map: TierMap,
): boolean {
  const target = map[tier];
  if (!target.available || typeof input['resume'] === 'string') {
    return false;
  }
  let changed = false;
  if (typeof input['model'] !== 'string' || input['model'] === '') {
    // oxlint-disable-next-line no-param-reassign -- a `tool_call` handler changes the call by mutating its input
    input['model'] = `${target.provider}/${target.model}`;
    changed = true;
  }
  if (
    target.thinking !== undefined &&
    (typeof input['thinking'] !== 'string' || input['thinking'] === '')
  ) {
    // oxlint-disable-next-line no-param-reassign -- see above
    input['thinking'] = target.thinking;
    changed = true;
  }
  return changed;
}
