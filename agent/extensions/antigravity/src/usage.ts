import type { Usage } from '@earendil-works/pi-ai';

export function emptyUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** Maps `usageMetadata`. Cached tokens leave `input`; thought tokens count in `output`. */
export function mapUsage(metadata: Record<string, unknown>): Usage {
  const cached = count(metadata['cachedContentTokenCount']);
  const thoughts = count(metadata['thoughtsTokenCount']);
  const input = Math.max(0, count(metadata['promptTokenCount']) - cached);
  const output = count(metadata['candidatesTokenCount']) + thoughts;
  const reported = count(metadata['totalTokenCount']);
  return {
    ...emptyUsage(),
    input,
    output,
    cacheRead: cached,
    reasoning: thoughts,
    totalTokens: reported > 0 ? reported : input + output + cached,
  };
}
