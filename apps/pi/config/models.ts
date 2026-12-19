export const routerTargets = {
  openai: {
    autoPlanning: 'gpt-6.3-astra',
    reviewPlanning: 'gpt-6.2-sol',
    implementation: 'gpt-6-luna',
  },
  anthropic: {
    autoPlanning: 'claude-opus-5-5',
    reviewPlanning: 'claude-sonnet-5-5',
    implementation: 'claude-haiku-5-5',
  },
} as const;

const tokensByReasoning = {
  high: 400_000,
  medium: 300_000,
  low: 200_000,
} as const;

export const models = (
  [
    ['openai', 'gpt-6.3-astra', 'high'],
    ['openai', 'gpt-6.2-sol', 'high'],
    ['openai', 'gpt-6.1-terra', 'medium'],
    ['openai', 'gpt-6-luna', 'low'],
    ['anthropic', 'claude-fable-5-2', 'high'],
    ['anthropic', 'claude-opus-5-5', 'high'],
    ['anthropic', 'claude-sonnet-5-5', 'medium'],
    ['anthropic', 'claude-haiku-5-5', 'low'],
  ] as const
).map(([provider, model, reasoning]) => {
  const tokens = tokensByReasoning[reasoning];
  return {
    provider,
    model,
    reasoning,
    context: { tokens, window: tokens, reserve: tokens / 10 },
  } as const;
});

export function contextTokens(provider: string, model: string) {
  return models.find(
    (item) => item.provider === provider && item.model === model,
  )?.context.tokens;
}
