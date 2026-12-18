import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  subagentDrain,
  subagentFinished,
  subagentStarted,
} from '@devastion/shared/events';
import {
  createEventBus,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { createNoopMeter, trace } from '@opentelemetry/api';
import type { Tracer } from '@opentelemetry/api';
import { expect, test, vi } from 'vitest';

import { attachSessionTelemetry } from './session.ts';
import type { StoredRun } from './session.ts';
import { createTelemetry } from './tracing.ts';

const traceId = '0af7651916cd43dd8448eb211c80319c';
const traceparent = `00-${traceId}-b7ad6b7169203331-01`;

// Starts spans with known IDs, so a test can tell which span a child joins.
function recordingTracer() {
  const started: Array<{ name: string; spanId: string }> = [];
  const tracer: Tracer = {
    startSpan(name, _options, parent) {
      const spanId = (started.length + 1).toString(16).padStart(16, '0');
      started.push({ name, spanId });
      const inherited = parent && trace.getSpanContext(parent);
      return trace.wrapSpanContext({
        traceId: inherited?.traceId ?? traceId,
        spanId,
        traceFlags: 1,
      });
    },
    startActiveSpan() {
      throw new Error('Not used by the telemetry adapter.');
    },
  };
  return { tracer, started };
}

function harness(tracer?: Tracer) {
  const events = createEventBus();
  const runs: Array<StoredRun> = [];
  const session = SessionManager.inMemory('/tmp');
  const pi = { on: () => () => {}, events };
  const closeStore = attachSessionTelemetry(pi, session, {
    store: { record: (run) => runs.push(run) },
    session,
  });
  const closeExporter =
    tracer &&
    attachSessionTelemetry(pi, session, {
      exporter: createTelemetry(tracer, createNoopMeter()),
    });
  const detach = () => {
    closeExporter?.();
    closeStore();
  };
  return { events, runs, detach };
}

const usage = {
  input: 100,
  output: 20,
  cacheRead: 300,
  cacheWrite: 0,
  totalTokens: 420,
  cost: { total: 0.25, totalFromProvider: true },
};

test.for([true, false])(
  'drains usage once on shutdown (runner first: %s)',
  async (runnerFirst, { onTestFinished }) => {
    const cwd = mkdtempSync(join(tmpdir(), 'drain-'));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const events = createEventBus();
    const runs: Array<StoredRun> = [];
    const session = SessionManager.inMemory(cwd);
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: join(cwd, 'agent'),
      settingsManager: SettingsManager.inMemory(),
      eventBus: events,
      extensionFactories: [
        (pi) => {
          attachSessionTelemetry(pi, session, {
            session,
            store: { record: (run) => runs.push(run) },
          });
        },
      ],
    });
    await loader.reload({ resolveProjectTrust: async () => false });
    const { errors, extensions } = loader.getExtensions();
    expect(errors).toEqual([]);
    const shutdown = extensions
      .find((ext) => ext.path.startsWith('<inline:'))
      ?.handlers.get('session_shutdown')?.[0];
    if (!shutdown) {
      throw new Error('Missing telemetry shutdown hook');
    }
    events.emit(subagentStarted, { id: 'a', name: 'reviewer' });
    let done: Promise<void> | undefined;
    const drain = () =>
      (done ??= Promise.resolve().then(() => {
        events.emit(subagentFinished, { id: 'a', outcome: 'cancelled', usage });
      }));
    events.on(subagentDrain, (reply) => {
      if (typeof reply === 'function') {
        Reflect.apply(reply, undefined, [drain()]);
      }
    });
    if (runnerFirst) {
      await drain();
    }
    await shutdown();
    await drain();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      outcome: 'cancelled',
      details: { cost: 0.25 },
    });
  },
);

test('records summed child usage on the subagent row', () => {
  const { events, runs, detach } = harness();
  events.emit(subagentStarted, { id: 'a', name: 'reviewer', carrier: {} });
  events.emit(subagentFinished, { id: 'a', outcome: 'ok', usage });
  detach();

  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({
    operation: 'subagent',
    label: 'reviewer',
    outcome: 'ok',
    tokens: {
      input: 100,
      output: 20,
      cache_read: 300,
      cache_write: 0,
      total: 420,
    },
    details: { cost: 0.25, source: 'provider_reported' },
  });
});

test.for([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined])(
  'ignores malformed usage without losing completion (%s)',
  (value) => {
    const { events, runs, detach } = harness();
    events.emit(subagentStarted, { id: 'a', name: 'reviewer' });
    events.emit(subagentFinished, {
      id: 'a',
      outcome: 'error',
      usage:
        value === undefined
          ? {
              ...usage,
              get output(): number {
                throw new Error('unreadable');
              },
            }
          : { ...usage, output: value },
    });
    detach();

    expect(runs[0]).toMatchObject({ outcome: 'error', tokens: undefined });
    expect(runs[0]?.details?.cost).toBeUndefined();
  },
);

test('parents the child on the dispatch span', () => {
  vi.stubEnv('TRACEPARENT', '');
  const { tracer, started } = recordingTracer();
  const { events, detach } = harness(tracer);
  const carrier: Record<string, unknown> = {};
  events.emit(subagentStarted, { id: 'a', name: 'reviewer', carrier });
  detach();

  const dispatch = started.find(
    ({ name }) => name === 'harness.subagent.dispatch',
  );
  expect(dispatch).toBeDefined();
  expect(carrier.traceparent).toBe(`00-${traceId}-${dispatch?.spanId}-01`);
});

test('continues a trace inherited through TRACEPARENT', () => {
  vi.stubEnv('TRACEPARENT', traceparent);
  const { events, detach } = harness();
  const carrier: Record<string, unknown> = {};
  events.emit(subagentStarted, { id: 'a', name: 'reviewer', carrier });
  detach();

  expect(carrier.traceparent).toBe(traceparent);
});

test('leaves the carrier empty without a trace context', () => {
  vi.stubEnv('TRACEPARENT', '');
  const { events, detach } = harness();
  const carrier: Record<string, unknown> = {};
  events.emit(subagentStarted, { id: 'a', name: 'reviewer', carrier });
  detach();

  expect(carrier).toEqual({});
});
