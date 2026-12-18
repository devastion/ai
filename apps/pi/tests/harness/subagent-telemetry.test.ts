import { expect, test, vi } from 'vitest';

import {
  childEnvironment,
  jsonOutput,
} from '../../extensions/subagents/child.ts';
import { addUsage, recordChildUsage } from '../../lib/usage.ts';
import type { UsageTotals } from '../../lib/usage.ts';

const traceparent = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';

function usage(total: number, totalFromProvider?: boolean) {
  return {
    input: 10,
    output: 5,
    cacheRead: 2,
    cacheWrite: 1,
    totalTokens: 18,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total,
      ...(totalFromProvider === undefined ? null : { totalFromProvider }),
    },
  };
}

test('ledger failure cannot invalidate valid output or lose dispatch totals', () => {
  const appendUsage = vi.fn(() => {
    throw new Error('ledger unavailable');
  });
  let total: UsageTotals | undefined;
  const parser = jsonOutput(
    (text) => text,
    (message, compaction) => {
      total = addUsage(
        total,
        recordChildUsage({ appendUsage }, 'reviewer', message, compaction),
      );
    },
  );
  const message = {
    role: 'assistant',
    provider: 'test',
    model: 'offline',
    usage: usage(0.25),
    stopReason: 'stop',
    content: [{ type: 'text', text: 'done' }],
  };
  const records = [
    { type: 'agent_start' },
    { type: 'message_end', message },
    { type: 'turn_end', message },
    { type: 'compaction_end', aborted: false, result: { usage: usage(0.125) } },
    { type: 'compaction_end', aborted: true, result: { usage: usage(1) } },
    { type: 'entry_appended', entry: { ...message, type: 'usage' } },
    { type: 'agent_settled', aborted: false },
  ];
  const bytes = Buffer.from(
    records.map((record) => JSON.stringify(record) + '\n').join(''),
  );
  for (const chunk of [bytes.subarray(0, 51), bytes.subarray(51)]) {
    parser.push(chunk);
  }
  expect(parser.finish()).toBe('done');
  expect(total).toMatchObject({ totalTokens: 54, cost: { total: 0.625 } });
  expect(appendUsage).toHaveBeenCalledTimes(2);
});

test('child environment excludes application values, preload flags and unused tool credentials', () => {
  vi.stubEnv('UNRELATED_APPLICATION_VALUE', 'test');
  vi.stubEnv('NODE_OPTIONS', 'test');
  vi.stubEnv('PI_TELEMETRY', '0');
  vi.stubEnv('EXA_API_KEY', 'test');
  const env = childEnvironment({});
  expect(env.UNRELATED_APPLICATION_VALUE).toBeUndefined();
  expect(env.NODE_OPTIONS).toBeUndefined();
  expect(env.PI_TELEMETRY).toBe('0');
  expect(env.EXA_API_KEY).toBeUndefined();
  expect(childEnvironment({}, ['web_search']).EXA_API_KEY === 'test').toBe(
    true,
  );
});

test('sums child usage across messages', () => {
  const total = addUsage(
    addUsage(undefined, usage(0.25, true)),
    usage(0.5, true),
  );

  expect(total).toEqual({
    input: 20,
    output: 10,
    cacheRead: 4,
    cacheWrite: 2,
    totalTokens: 36,
    cost: { total: 0.75, totalFromProvider: true },
  });
});

test('keeps the cost source of priced messages', () => {
  const reported = usage(0.25, true);
  const unpriced = usage(0);

  expect(addUsage(addUsage(undefined, reported), unpriced)?.cost).toEqual({
    total: 0.25,
    totalFromProvider: true,
  });
  expect(addUsage(addUsage(undefined, unpriced), reported)?.cost).toEqual({
    total: 0.25,
    totalFromProvider: true,
  });
  expect(addUsage(addUsage(undefined, reported), usage(0.1))?.cost).toEqual({
    total: 0.35,
    totalFromProvider: false,
  });
  expect(addUsage(undefined, unpriced)?.cost.totalFromProvider).toBe(false);
  expect(addUsage(undefined, undefined)).toBeUndefined();
});

test('starts the child with the dispatch trace and no local store', () => {
  vi.stubEnv(
    'TRACEPARENT',
    '00-ffffffffffffffffffffffffffffffff-ffffffffffffffff-01',
  );
  vi.stubEnv('TRACESTATE', 'inherited=1');
  const env = childEnvironment({ traceparent, tracestate: 'vendor=1' });

  expect(env.PI_TELEMETRY_STORE).toBe('0');
  expect(env.TRACEPARENT).toBe(traceparent);
  expect(env.TRACESTATE).toBe('vendor=1');
});

test('drops inherited or malformed trace context', () => {
  vi.stubEnv('TRACEPARENT', traceparent);
  vi.stubEnv('TRACESTATE', 'inherited=1');

  const empty = childEnvironment({});
  expect(empty.TRACEPARENT).toBeUndefined();
  expect(empty.TRACESTATE).toBeUndefined();

  const malformed = childEnvironment({
    traceparent: `${traceparent}\nX=1`,
    tracestate: 'vendor=1',
  });
  expect(malformed.TRACEPARENT).toBeUndefined();
  expect(malformed.TRACESTATE).toBeUndefined();
});
