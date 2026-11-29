/* oxlint-disable unicorn/no-null -- the summary uses null for absent values */
import { describe, expect, it } from 'vitest';

import { diagnose, firstDifference } from '../src/diagnose.ts';
import type { DiagCapture } from '../src/diagnose.ts';
import type { Summary } from '../src/summary.ts';

function capture(usage: { input: number; cacheRead: number; cacheWrite?: number }, request?: unknown): DiagCapture {
  const summary: Summary = {
    n: 1,
    provider: 'p',
    api: 'a',
    model: 'm',
    events: 1,
    truncated: false,
    ttftMs: 1,
    durationMs: 1,
    outputTokensPerSec: null,
    usage: { output: 1, cost: 0, cacheWrite: 0, ...usage },
    cacheHitRate: null,
    stopReason: 'stop',
    toolCalls: [],
    error: null,
    file: null,
    requestFile: null,
  };
  return { summary, request };
}

const BASE = 'Cache miss: the prompt prefix changed.';

describe('diagnose', () => {
  it('needs two captures', () => {
    expect([diagnose([capture({ input: 1, cacheRead: 0 })]).miss]).toStrictEqual([false]);
  });

  it('reports a miss when cache read drops to zero and the prompt grew', () => {
    const result = diagnose([capture({ input: 10, cacheRead: 500 }), capture({ input: 700, cacheRead: 0 })]);
    expect(result).toStrictEqual({ miss: true, text: BASE });
  });

  it.each([
    ['cache still read', { input: 10, cacheRead: 500 }, { input: 10, cacheRead: 400 }],
    ['no cache before', { input: 10, cacheRead: 0 }, { input: 700, cacheRead: 0 }],
    ['prompt shrank', { input: 10, cacheRead: 500 }, { input: 5, cacheRead: 0 }],
  ])('reports no miss: %s', (_name, a, b) => {
    expect([diagnose([capture(a), capture(b)]).miss]).toStrictEqual([false]);
  });

  it('names the system prompt when the requests differ there', () => {
    const result = diagnose([
      capture({ input: 1, cacheRead: 500 }, { system: 'a', messages: [] }),
      capture({ input: 900, cacheRead: 0 }, { system: 'b', messages: [] }),
    ]);
    expect(result.text).toBe(`${BASE} First difference: system prompt.`);
  });

  it('still reports the miss when only one request was captured', () => {
    const result = diagnose([
      capture({ input: 1, cacheRead: 500 }, { system: 'a' }),
      capture({ input: 900, cacheRead: 0 }),
    ]);
    expect(result.text).toBe(BASE);
  });
});

describe('diagnose details', () => {
  const usage = [capture({ input: 1, cacheRead: 500 }), capture({ input: 900, cacheRead: 0 })];

  it('says the provider or model changed instead of a prefix change', () => {
    const [first, second] = usage;
    const switched = { ...second, summary: { ...second?.summary, model: 'other' } } as DiagCapture;
    const result = diagnose([first as DiagCapture, switched]);
    expect(result.text).toContain('provider or model changed');
    expect(result.text).not.toContain('prefix');
  });

  it('ignores cache_control keys when comparing requests', () => {
    const a = { system: [{ text: 's', cache_control: { type: 'ephemeral' } }], messages: [1] };
    const b = { system: [{ text: 's' }], messages: [1] };
    expect(firstDifference(a, b)).toBeUndefined();
  });

  it('gives no location when the message arrays do not share a start', () => {
    expect(firstDifference({ messages: [1, 2] }, { messages: [9, 2] })).toBeUndefined();
  });
});

describe('firstDifference', () => {
  it('checks system, then tools, then messages', () => {
    expect(firstDifference({ instructions: 'a' }, { instructions: 'b' })).toBe('system prompt');
    expect(firstDifference({ tools: [1] }, { tools: [2] })).toBe('tool list');
    expect(firstDifference({ input: [1, 2, 3] }, { input: [1, 9, 3] })).toBe('message 1');
    expect(firstDifference({ contents: [1] }, { contents: [1, 2] })).toBeUndefined();
    expect(firstDifference('x', {})).toBeUndefined();
  });
});
