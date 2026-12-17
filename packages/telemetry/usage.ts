import { asRecord } from '@devastion/shared/json';
import type { MessageEndEvent } from '@earendil-works/pi-coding-agent';

export type Assistant = Extract<
  MessageEndEvent['message'],
  { role: 'assistant' }
>;
export type UsageCounts = Pick<
  Assistant['usage'],
  'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'totalTokens'
> & { cost: Pick<Assistant['usage']['cost'], 'total' | 'totalFromProvider'> };
export type CostSource = 'estimated' | 'provider_reported';
export type Cost = { value: number; source: CostSource };

export function failureCategory(tool: string, result: unknown) {
  const content = asRecord(result)?.content;
  const text = Array.isArray(content)
    ? content
        .flatMap((item) => {
          const part = asRecord(item);
          return typeof part?.text === 'string' ? [part.text] : [];
        })
        .join(' ')
        .slice(0, 2048)
    : '';
  if (
    tool === 'edit' &&
    /could not find (?:the exact text|edits\[)|must be unique/iu.test(text)
  ) {
    return 'edit mismatch';
  }
  if (/command not found|command exited with code 127\b/iu.test(text)) {
    return 'command unavailable';
  }
  if (/\bENOENT\b|no such file or directory|file not found/iu.test(text)) {
    return 'missing path';
  }
  if (/\b(?:EACCES|EPERM)\b|permission denied/iu.test(text)) {
    return 'permission denied';
  }
  if (/timed out|timeout|ETIMEDOUT/iu.test(text)) {
    return 'timeout';
  }
  if (/command exited with code/iu.test(text)) {
    return 'nonzero exit';
  }
  return 'other';
}

export function observedCost(usage: UsageCounts): Cost | undefined {
  const { total, totalFromProvider } = usage.cost;
  if (
    !Number.isFinite(total) ||
    total < 0 ||
    (total === 0 && !totalFromProvider)
  ) {
    return undefined;
  }
  return {
    value: total,
    source: totalFromProvider ? 'provider_reported' : 'estimated',
  };
}

export function observedTokens(usage: UsageCounts) {
  return {
    input: tokenCount(usage.input),
    output: tokenCount(usage.output),
    cache_read: tokenCount(usage.cacheRead),
    cache_write: tokenCount(usage.cacheWrite),
    total: tokenCount(usage.totalTokens),
  };
}

function tokenCount(value: number): number | undefined {
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function safeName(value: string | undefined): string | undefined {
  return value && /^[a-z0-9][a-z0-9_.:/@-]{0,95}$/iu.test(value)
    ? value
    : undefined;
}
