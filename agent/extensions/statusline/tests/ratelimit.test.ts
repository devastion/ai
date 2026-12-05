import { describe, expect, it } from 'vitest';

import {
  parseAnthropic,
  parseCodex,
  parseDuration,
  parseOpenAi,
  parseRateLimit,
  resetAfter,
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
      { label: '5h', usedPct: 10, resetAt: NOW + 7_200_000, expiresAtReset: true },
      { label: '7d', usedPct: 64, resetAt: NOW + 3_600_000, expiresAtReset: true },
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

    expect(windows).toStrictEqual([{ label: '5h', usedPct: 42, resetAt: NOW - 5000, expiresAtReset: true }]);
  });

  it('gives a window without any reset header no countdown', () => {
    expect(
      parseCodex({ 'x-codex-primary-used-percent': '42', 'x-codex-primary-reset-after-seconds': '-1' }, NOW),
    ).toStrictEqual([{ label: 'primary', usedPct: 42 }]);
  });

  it('skips missing and empty windows, and names a window without a length', () => {
    expect(parseCodex({ 'content-type': 'x' }, NOW)).toStrictEqual([]);
    expect(parseCodex({ 'x-codex-primary-used-percent': 'n/a' }, NOW)).toStrictEqual([]);
    expect(parseCodex({ 'x-codex-primary-used-percent': '0' }, NOW)).toStrictEqual([]);
    expect(
      parseCodex({ 'x-codex-primary-used-percent': '0', 'x-codex-secondary-used-percent': '3' }, NOW),
    ).toStrictEqual([{ label: 'secondary', usedPct: 3 }]);
  });

  it('matches header names case-insensitively', () => {
    expect(
      parseCodex({ 'X-Codex-Primary-Used-Percent': '7', 'X-Codex-Primary-Window-Minutes': '60' }, NOW),
    ).toStrictEqual([{ label: '1h', usedPct: 7 }]);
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

  it('keeps one window for Anthropic and the OpenAI API', () => {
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

    expect([anthropic.map((w) => w.label), openai.map((w) => w.label)]).toStrictEqual([['5h'], ['tok']]);
  });
});

describe('parseDuration', () => {
  it('parses compound durations and rejects garbage', () => {
    expect(parseDuration('1h2m3s')).toBe(3_723_000);
    expect(parseDuration('20ms')).toBe(20);
    expect(parseDuration('abc5s')).toBeUndefined();
  });
});

describe('resetAfter', () => {
  const windows = [
    { label: '5h', usedPct: 50, resetAt: NOW + 1000, expiresAtReset: true },
    { label: 'req', usedPct: 10 },
  ];

  it('is true while a countdown runs and once for a reset since the previous check', () => {
    expect([
      resetAfter(windows, NOW),
      resetAfter(windows, NOW + 999),
      // A check delayed by hours still sees the reset that passed since the previous one.
      resetAfter(windows, NOW - 3_600_000),
    ]).toStrictEqual([true, true, true]);
  });

  it('is false once the previous check was at or after every reset, or without resets', () => {
    expect([resetAfter(windows, NOW + 1000), resetAfter([{ label: 'req', usedPct: 10 }], 0)]).toStrictEqual([
      false,
      false,
    ]);
  });
});
