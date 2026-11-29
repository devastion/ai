export const TIERS = ['strong', 'mid', 'cheap'] as const;
export type Tier = (typeof TIERS)[number];

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export type TierModel = {
  readonly provider: string;
  readonly model: string;
  readonly thinking?: ThinkingLevel;
};

export type Preset = {
  readonly description: string;
  /** Main session model, by tier. */
  readonly main: { readonly tier: Tier; readonly thinking?: ThinkingLevel };
  readonly tiers: Readonly<Record<Tier, TierModel>>;
  /** Appended to the system prompt while the preset is active. */
  readonly instructions?: string;
  /** Asked before the preset is applied; no means nothing changes. */
  readonly confirm?: string;
};

export type PresetSource = 'global' | 'project';
export type PresetEntry = {
  readonly name: string;
  readonly preset: Preset;
  readonly source: PresetSource;
};

/** A tier after lookup: `available` means the model exists and its provider has credentials. */
export type ResolvedTier = TierModel & { readonly available: boolean; readonly reason?: string };
export type TierMap = Readonly<Record<Tier, ResolvedTier>>;

export function isTier(value: unknown): value is Tier {
  return typeof value === 'string' && (TIERS as readonly string[]).includes(value);
}

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return typeof value === 'string' && (THINKING_LEVELS as readonly string[]).includes(value);
}

/** Builds a per-tier record without a type assertion. */
export function mapTiers<T>(fn: (tier: Tier) => T): Record<Tier, T> {
  return { strong: fn('strong'), mid: fn('mid'), cheap: fn('cheap') };
}
