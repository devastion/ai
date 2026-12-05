import type { AssistantMessage } from '@earendil-works/pi-ai';
import { describe, expect, it } from 'vitest';

import { createBuffer, pushEvent } from '../src/buffer.ts';
import { buildSummary, formatMs, percent, readSummary } from '../src/summary.ts';
import type { Summary } from '../src/summary.ts';
import { assistantMessage } from './fake-pi.ts';

const LIMITS = { maxEvents: 100, maxBytes: 100_000 };

function summaryOf(overrides: Record<string, unknown> = {}): Summary {
  const buffer = createBuffer(0, LIMITS);
  pushEvent(buffer, { type: 'message_start' }, 100);
  pushEvent(buffer, { type: 'content_block_delta' }, 500);
  // SAFETY: the fixture has every field `buildSummary` reads.
  const message = assistantMessage(overrides) as unknown as AssistantMessage;
  return buildSummary({ n: 1, message, buffer, endedAt: 2000 });
}

describe('buildSummary', () => {
  it('computes timing, speed, usage and tool names without content', () => {
    const summary = summaryOf();

    expect(summary).toMatchObject({
      n: 1,
      events: 2,
      ttftMs: 500,
      durationMs: 2000,
      outputTokensPerSec: (50 * 1000) / 1500,
      toolCalls: ['read'],
      error: null,
      file: null,
      requestFile: null,
    });
    expect(JSON.stringify(summary)).not.toContain('SECRET');
  });

  it('computes the cache hit rate over input, cache read and cache write', () => {
    const usage = { input: 10, output: 1, cacheRead: 80, cacheWrite: 10, totalTokens: 101, cost: { total: 0 } };

    expect(summaryOf({ usage }).cacheHitRate).toBe(0.8);
  });

  it('reports the provider error and no hit rate when no prompt usage was reported', () => {
    const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } };

    expect(summaryOf({ usage, stopReason: 'error', errorMessage: '429 rate limited' })).toMatchObject({
      cacheHitRate: null,
      error: '429 rate limited',
      stopReason: 'error',
    });
  });

  it('falls back to the first event when no content event came', () => {
    const buffer = createBuffer(0, LIMITS);
    pushEvent(buffer, { type: 'ping' }, 70);
    // SAFETY: the fixture has every field `buildSummary` reads.
    const message = assistantMessage() as unknown as AssistantMessage;

    expect(buildSummary({ n: 2, message, buffer, endedAt: 100 }).ttftMs).toBe(70);
  });
});

describe('readSummary', () => {
  it('accepts a built summary and rejects malformed fields', () => {
    const good = summaryOf();

    expect(readSummary(good)).toStrictEqual(good);
    expect(readSummary({ ...good, toolCalls: 'read' })).toBeUndefined();
    expect(readSummary({ ...good, ttftMs: 'fast' })).toBeUndefined();
    expect(readSummary({ ...good, usage: { input: 1 } })).toBeUndefined();
    expect(readSummary({ ...good, file: 5 })).toBeUndefined();
  });
});

describe('formatting', () => {
  it('formats rates and durations', () => {
    expect(percent(0.456)).toBe('46%');
    expect(percent(null)).toBe('n/a');
    expect(formatMs(250)).toBe('250ms');
    expect(formatMs(1500)).toBe('1.5s');
    expect(formatMs(null)).toBe('n/a');
  });
});
