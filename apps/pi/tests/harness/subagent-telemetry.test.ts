import { expect, test, vi } from 'vitest';

import { childEnvironment } from '../../extensions/subagents/child.ts';
import { addUsage } from '../../lib/usage.ts';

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
