import { describe, expect, it } from 'vitest';

import {
  mergeRateLimits,
  parseAnthropic,
  parseCodex,
  parseDuration,
  parseOpenAi,
  parseRateLimit,
  needsRateRender,
  RATE_MAX_AGE_MS,
  visibleRateLimits,
} from '../src/ratelimit.ts';

const NOW = 1_000_000;

describe('parseAnthropic', () => {
  const headers = {
    'anthropic-ratelimit-unified-5h-utilization': '0.37',
    'anthropic-ratelimit-unified-5h-reset': '2000',
    'anthropic-ratelimit-unified-7d-utilization': '0.12',
    'anthropic-ratelimit-unified-7d-reset': '9000',
  };

  it('shows the more used window when there is no representative claim', () => {
    const [limit] = parseAnthropic(headers);

    expect(limit?.label).toBe('5h');
    expect(limit?.usedPct).toBeCloseTo(37);
    expect(limit?.resetAt).toBe(2_000_000);
  });

  it('shows the window that the representative claim names', () => {
    const [limit] = parseAnthropic({ ...headers, 'anthropic-ratelimit-unified-representative-claim': 'seven_day' });

    expect(limit?.label).toBe('7d');
    expect(limit?.usedPct).toBeCloseTo(12);
  });

  it('matches header names case-insensitively and returns no windows without data', () => {
    const [window] = parseAnthropic({ 'Anthropic-RateLimit-Unified-5h-Utilization': '0.5' });

    expect(window?.label).toBe('5h');
    expect(parseAnthropic({ 'content-type': 'x' })).toStrictEqual([]);
  });
});

describe('parseCodex', () => {
  const RESET_AT = NOW / 1000 + 7200;

  it('returns both windows in header order, labelled by length, each with its own reset', () => {
    const windows = parseCodex(
      {
        'x-codex-primary-used-percent': '10',
        'x-codex-primary-window-minutes': '300',
        'x-codex-primary-reset-at': String(RESET_AT),
        'x-codex-secondary-used-percent': '64',
        'x-codex-secondary-window-minutes': '10080',
        'x-codex-secondary-reset-after-seconds': '3600',
      },
      NOW,
    );

    expect(windows).toStrictEqual([
      { label: '5h', slot: 'primary', usedPct: 10, resetAt: NOW + 7_200_000, expiresAtReset: true },
      { label: '7d', slot: 'secondary', usedPct: 64, resetAt: NOW + 3_600_000, expiresAtReset: true },
    ]);
  });

  it('prefers reset-at over reset-after-seconds', () => {
    const [primary] = parseCodex(
      {
        'x-codex-primary-used-percent': '20',
        'x-codex-primary-reset-at': String(RESET_AT),
        'x-codex-primary-reset-after-seconds': '60',
      },
      NOW,
    );

    expect(primary?.resetAt).toBe(NOW + 7_200_000);
  });

  it('falls back to reset-after-seconds only when reset-at is missing or invalid', () => {
    const resets = ['', 'soon', '0', '-5', 'Infinity'].map(
      (at) =>
        parseCodex(
          {
            'x-codex-primary-used-percent': '20',
            'x-codex-primary-reset-at': at,
            'x-codex-primary-reset-after-seconds': '60',
          },
          NOW,
        )[0]?.resetAt,
    );

    expect(resets).toStrictEqual([NOW + 60_000, NOW + 60_000, NOW + 60_000, NOW + 60_000, NOW + 60_000]);
  });

  it('keeps a valid past reset-at over reset-after-seconds, so the window counts as reset', () => {
    const windows = parseCodex(
      {
        'x-codex-primary-used-percent': '42',
        'x-codex-primary-window-minutes': '300',
        'x-codex-primary-reset-at': String(NOW / 1000 - 5),
        'x-codex-primary-reset-after-seconds': '60',
      },
      NOW,
    );

    expect(windows).toStrictEqual([
      { label: '5h', slot: 'primary', usedPct: 42, resetAt: NOW - 5000, expiresAtReset: true },
    ]);
  });

  it('gives a window without any reset header no countdown', () => {
    expect(
      parseCodex({ 'x-codex-primary-used-percent': '42', 'x-codex-primary-reset-after-seconds': '-1' }, NOW),
    ).toStrictEqual([{ label: 'primary', slot: 'primary', usedPct: 42 }]);
  });

  it('skips missing and empty windows, and names a window without a length', () => {
    expect(parseCodex({ 'content-type': 'x' }, NOW)).toStrictEqual([]);
    expect(parseCodex({ 'x-codex-primary-used-percent': 'n/a' }, NOW)).toStrictEqual([]);
    expect(parseCodex({ 'x-codex-primary-used-percent': '0' }, NOW)).toStrictEqual([]);
    expect(
      parseCodex({ 'x-codex-primary-used-percent': '0', 'x-codex-secondary-used-percent': '3' }, NOW),
    ).toStrictEqual([{ label: 'secondary', slot: 'secondary', usedPct: 3 }]);
  });

  it('matches header names case-insensitively', () => {
    expect(
      parseCodex({ 'X-Codex-Primary-Used-Percent': '7', 'X-Codex-Primary-Window-Minutes': '60' }, NOW),
    ).toStrictEqual([{ label: '1h', slot: 'primary', usedPct: 7 }]);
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

    const [tokens, requests] = limit;

    expect(tokens).toStrictEqual({ label: 'tok', usedPct: 75, resetAt: NOW + 90_000 });
    expect(requests?.label).toBe('req');
    expect(requests?.usedPct).toBeCloseTo(10);
  });

  it('skips a window with a zero limit', () => {
    expect(
      parseOpenAi({ 'x-ratelimit-limit-requests': '0', 'x-ratelimit-remaining-requests': '0' }, NOW),
    ).toStrictEqual([]);
  });
});

describe('parseRateLimit', () => {
  it('returns no window for an unknown provider, whatever the headers', () => {
    expect(
      parseRateLimit('groq', { 'x-ratelimit-limit-requests': '1', 'x-ratelimit-remaining-requests': '0' }, NOW),
    ).toStrictEqual([]);
  });

  it('uses the parser of the provider', () => {
    const headers = { 'x-codex-primary-used-percent': '5' };

    expect(parseRateLimit('openai-codex', headers, NOW).map((w) => w.usedPct)).toStrictEqual([5]);
    expect(parseRateLimit('openai', headers, NOW)).toStrictEqual([]);
  });

  it('caches both windows in preference order for Anthropic and the OpenAI API', () => {
    const anthropic = parseRateLimit(
      'anthropic',
      {
        'anthropic-ratelimit-unified-5h-utilization': '0.37',
        'anthropic-ratelimit-unified-7d-utilization': '0.12',
      },
      NOW,
    );
    const openai = parseRateLimit(
      'openai',
      {
        'x-ratelimit-limit-requests': '100',
        'x-ratelimit-remaining-requests': '90',
        'x-ratelimit-limit-tokens': '1000',
        'x-ratelimit-remaining-tokens': '250',
      },
      NOW,
    );

    expect([anthropic.map((w) => w.label), openai.map((w) => w.label)]).toStrictEqual([
      ['5h', '7d'],
      ['tok', 'req'],
    ]);
  });
});

describe('partial rate responses', () => {
  it.each([
    {
      provider: 'anthropic',
      first: { 'anthropic-ratelimit-unified-5h-utilization': '0.5' },
      next: {
        'anthropic-ratelimit-unified-7d-utilization': '0.8',
        'anthropic-ratelimit-unified-representative-claim': 'five_hour',
      },
      oldLabel: '5h',
      newLabel: '7d',
    },
    {
      provider: 'openai',
      first: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '50' },
      next: { 'x-ratelimit-limit-tokens': '100', 'x-ratelimit-remaining-tokens': '75' },
      oldLabel: 'req',
      newLabel: 'tok',
    },
  ])('keeps omitted $provider usage and its original age cap', ({ provider, first, next, oldLabel, newLabel }) => {
    const cached = mergeRateLimits(provider, first, [], NOW);
    const deadline = NOW + RATE_MAX_AGE_MS;
    const merged = mergeRateLimits(provider, next, cached, deadline - 1);

    expect(visibleRateLimits(provider, merged, deadline - 1)).toMatchObject([
      { label: oldLabel, usedPct: 50, freshUntil: deadline },
    ]);
    expect(visibleRateLimits(provider, merged, deadline)).toMatchObject([
      { label: newLabel, freshUntil: deadline - 1 + RATE_MAX_AGE_MS },
    ]);
  });
});

describe('parseDuration', () => {
  it('parses compound durations and rejects garbage', () => {
    expect(parseDuration('1h2m3s')).toBe(3_723_000);
    expect(parseDuration('20ms')).toBe(20);
    expect(parseDuration('abc5s')).toBeUndefined();
  });
});

describe('needsRateRender', () => {
  const windows = [
    { label: '5h', usedPct: 50, resetAt: NOW + 1000, expiresAtReset: true },
    { label: 'req', usedPct: 10 },
  ];

  it('is true while a countdown runs and once for a reset since the previous check', () => {
    expect([
      needsRateRender(windows, NOW, NOW + 999),
      needsRateRender(windows, NOW + 999, NOW + 1000),
      // A check delayed by hours still sees the reset that passed since the previous one.
      needsRateRender(windows, NOW, NOW + 3_600_000),
    ]).toStrictEqual([true, true, true]);
  });

  it('is false once the previous check was at or after every reset, or without resets', () => {
    expect([
      needsRateRender(windows, NOW + 1000, NOW + 1001),
      needsRateRender([{ label: 'req', usedPct: 10 }], 0, NOW),
    ]).toStrictEqual([false, false]);
  });
});
