import type { Preset } from './extensions/preset/src/types.ts';

// Model ids checked on 2026-11-29 with `pi --list-models` (anthropic, openai). The antigravity ids come
// from the static catalog in extensions/antigravity/src/catalog.ts: that provider registers its
// models at runtime, so `pi --list-models` does not show them. The OpenAI ids follow the
// tier table in config.ts (gpt-6.2-sol, gpt-6.1-terra, gpt-6-luna).
export const presets: Record<string, Preset> = {
  anthropic: {
    description: 'Claude Opus, Sonnet and Haiku',
    main: { tier: 'mid', thinking: 'high' },
    tiers: {
      strong: { provider: 'anthropic', model: 'claude-opus-5-5' },
      mid: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
      cheap: { provider: 'anthropic', model: 'claude-haiku-5-5' },
    },
  },
  openai: {
    description: 'GPT Sol, Terra and Luna',
    main: { tier: 'mid', thinking: 'high' },
    tiers: {
      strong: { provider: 'openai', model: 'gpt-6.2-sol' },
      mid: { provider: 'openai', model: 'gpt-6.1-terra' },
      cheap: { provider: 'openai', model: 'gpt-6-luna' },
    },
  },
  antigravity: {
    description: 'Gemini through Google Antigravity login',
    main: { tier: 'mid', thinking: 'high' },
    tiers: {
      strong: { provider: 'antigravity', model: 'google/gemini-4-neon' },
      mid: { provider: 'antigravity', model: 'google/gemini-4-hydrogen' },
      cheap: { provider: 'antigravity', model: 'google/gemini-3.8-flash' },
    },
    confirm:
      "Antigravity login from third-party tools is against Google's terms; your Google account can be restricted. Continue?",
  },
};
