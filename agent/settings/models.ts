import type { PiSettings } from '../types/settings.ts';

type ModelThinkingLevel = NonNullable<PiSettings['modelThinkingLevels']>[string];

/** Single source of truth: order is the enabledModels order. */
const modelTable = [
  ['anthropic/claude-opus-5-5', 'medium'],
  ['anthropic/claude-sonnet-5-5', 'medium'],
  ['anthropic/claude-haiku-5-5', 'low'],
  ['openai/gpt-6.2-sol', 'medium'],
  ['openai/gpt-6.1-terra', 'medium'],
  ['openai/gpt-6-luna', 'medium'],
  ['google/gemini-4-neon', 'medium'],
  ['google/gemini-4-hydrogen', 'medium'],
  ['google/gemini-3.8-flash', 'low'],
] as const satisfies ReadonlyArray<readonly [string, ModelThinkingLevel]>;

export const enabledModels: string[] = modelTable.map(([id]) => id);

export const modelThinkingLevels: Record<string, ModelThinkingLevel> = Object.fromEntries(
  modelTable.map(([id, level]) => [id, level]),
);
