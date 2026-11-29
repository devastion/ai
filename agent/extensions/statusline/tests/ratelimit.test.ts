import { describe, expect, it } from 'vitest';

import { parseAnthropic, parseCodex, parseDuration, parseOpenAi, parseRateLimit } from '../src/ratelimit.ts';

const NOW = 1_000_000;

describe('parseAnthropic', () => {
  const headers = {
    'anthropic-ratelimit-unified-5h-utilization': '0.37',
    'anthropic-ratelimit-unified-5h-reset': '2000',
    'anthropic-ratelimit-unified-7d-utilization': '0.12',
    'anthropic-ratelimit-unified-7d-reset': '9000',
  };

  it('shows the more used window when there is no representative claim', () => {
    const limit = parseAnthropic(headers);
    expect(limit?.label).toBe('5h');
    expect(limit?.usedPct).toBeCloseTo(37);
    expect(limit?.resetAt).toBe(2_000_000);
  });

  it('shows the window that the representative claim names', () => {
    const limit = parseAnthropic({ ...headers, 'anthropic-ratelimit-unified-representative-claim': 'seven_day' });
    expect(limit?.label).toBe('7d');
    expect(limit?.usedPct).toBeCloseTo(12);
  });

  it('matches header names case-insensitively and returns undefined without data', () => {
    expect(parseAnthropic({ 'Anthropic-RateLimit-Unified-5h-Utilization': '0.5' })?.label).toBe('5h');
    expect(parseAnthropic({ 'content-type': 'x' })).toBeUndefined();
  });
});

describe('parseCodex', () => {
  it('shows the more used window, labelled by its length', () => {
    const limit = parseCodex(
      {
        'x-codex-primary-used-percent': '10',
        'x-codex-primary-window-minutes': '300',
        'x-codex-secondary-used-percent': '64',
        'x-codex-secondary-window-minutes': '10080',
        'x-codex-secondary-reset-after-seconds': '3600',
      },
      NOW,
    );
    expect(limit).toStrictEqual({ label: '7d', usedPct: 64, resetAt: NOW + 3_600_000 });
  });
});

describe('parseOpenAi', () => {
  it('shows the more used of requests and tokens', () => {
    const limit = parseOpenAi(
      {
        'x-ratelimit-limit-requests': '100',
        'x-ratelimit-remaining-requests': '90',
        'x-ratelimit-limit-tokens': '1000',
        'x-ratelimit-remaining-tokens': '250',
        'x-ratelimit-reset-tokens': '1m30s',
      },
      NOW,
    );
    expect(limit).toStrictEqual({ label: 'tok', usedPct: 75, resetAt: NOW + 90_000 });
  });

  it('skips a window with a zero limit', () => {
    expect(
      parseOpenAi({ 'x-ratelimit-limit-requests': '0', 'x-ratelimit-remaining-requests': '0' }, NOW),
    ).toBeUndefined();
  });
});

describe('parseRateLimit', () => {
  it('returns undefined for an unknown provider, whatever the headers', () => {
    expect(
      parseRateLimit('groq', { 'x-ratelimit-limit-requests': '1', 'x-ratelimit-remaining-requests': '0' }, NOW),
    ).toBeUndefined();
  });

  it('uses the parser of the provider', () => {
    const headers = { 'x-codex-primary-used-percent': '5' };
    expect(parseRateLimit('openai-codex', headers, NOW)?.usedPct).toBe(5);
    expect(parseRateLimit('openai', headers, NOW)).toBeUndefined();
  });
});

describe('parseDuration', () => {
  it('parses compound durations and rejects garbage', () => {
    expect(parseDuration('1h2m3s')).toBe(3_723_000);
    expect(parseDuration('20ms')).toBe(20);
    expect(parseDuration('abc5s')).toBeUndefined();
  });
});
