import { resolveTiers } from './tiers.ts';
import type { RegistryLike } from './tiers.ts';
import { TIERS } from './types.ts';
import type { PresetEntry, ThinkingLevel, TierMap } from './types.ts';

export type ApplyDeps<M> = {
  readonly registry: RegistryLike<M>;
  /** `false` when the model's provider has no credentials, as `pi.setModel` does. */
  readonly setModel: (model: M) => Promise<boolean>;
  readonly setThinkingLevel: (level: ThinkingLevel) => void;
  readonly confirm: (title: string, message: string) => Promise<boolean>;
};

export type ApplyOptions = {
  /** The preset's `confirm` text was already accepted on this branch. */
  readonly confirmed: boolean;
  /** The user named a model on the command line: leave the main model and thinking alone. */
  readonly keepMainModel: boolean;
};

export type ApplyReport =
  | {
      readonly kind: 'applied';
      readonly name: string;
      readonly main: { readonly provider: string; readonly model: string };
      readonly tiers: TierMap;
      /** `tier (reason)` for every tier other than the main one that cannot be used. */
      readonly unavailable: readonly string[];
    }
  | { readonly kind: 'declined' }
  | { readonly kind: 'refused'; readonly reason: string };

export function noCredentials(provider: string): string {
  return `No credentials for ${provider}; run /login ${provider} or set its API key.`;
}

/** Why a preset cannot be applied at all, or `undefined`. Used by the selector too. */
export function unavailableReason<M>(
  entry: PresetEntry,
  registry: RegistryLike<M>,
): string | undefined {
  const { map } = resolveTiers(entry.preset, registry);
  const main = map[entry.preset.main.tier];
  if (main.available) {
    return undefined;
  }
  return main.reason === 'model not registered'
    ? `${main.provider}/${main.model} is not registered`
    : noCredentials(main.provider);
}

function refusal(
  main: { readonly provider: string; readonly model: string; readonly available: boolean },
  model: unknown,
): string | undefined {
  if (model === undefined) {
    return `${main.provider}/${main.model} is not registered`;
  }
  return main.available ? undefined : noCredentials(main.provider);
}

async function switchMain<M>(
  deps: ApplyDeps<M>,
  model: M,
  thinking: ThinkingLevel | undefined,
): Promise<boolean> {
  if (!(await deps.setModel(model))) {
    return false;
  }
  if (thinking !== undefined) {
    deps.setThinkingLevel(thinking);
  }
  return true;
}

async function declined<M>(
  deps: ApplyDeps<M>,
  entry: PresetEntry,
  confirmed: boolean,
): Promise<boolean> {
  const { confirm } = entry.preset;
  if (confirm === undefined || confirmed) {
    return false;
  }
  return !(await deps.confirm(entry.name, confirm));
}

/**
 * The main model is all or nothing: a refused or declined preset changes nothing. Other tiers
 * that are unavailable are reported, not fatal.
 */
export async function applyPreset<M>(
  deps: ApplyDeps<M>,
  entry: PresetEntry,
  options: ApplyOptions,
): Promise<ApplyReport> {
  const { preset, name } = entry;
  const { map, models } = resolveTiers(preset, deps.registry);
  const mainTier = preset.main.tier;
  const main = map[mainTier];
  const mainModel = models[mainTier];
  const reason = options.keepMainModel ? undefined : refusal(main, mainModel);
  if (reason !== undefined) {
    return { kind: 'refused', reason };
  }
  if (await declined(deps, entry, options.confirmed)) {
    return { kind: 'declined' };
  }
  if (!options.keepMainModel && mainModel !== undefined) {
    const ok = await switchMain(deps, mainModel, preset.main.thinking ?? main.thinking);
    if (!ok) {
      return { kind: 'refused', reason: noCredentials(main.provider) };
    }
  }
  const unavailable = TIERS.filter((tier) => tier !== mainTier && !map[tier].available).map(
    (tier) => `${tier} (${map[tier].reason ?? 'unavailable'})`,
  );
  return {
    kind: 'applied',
    name,
    main: { provider: main.provider, model: main.model },
    tiers: map,
    unavailable,
  };
}
