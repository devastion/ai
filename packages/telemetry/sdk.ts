import {
  createNoopMeter,
  metrics,
  ProxyTracerProvider,
  trace,
} from '@opentelemetry/api';
import type { MeterProvider, TracerProvider } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

import { scope } from './metrics.ts';
import { createTelemetry } from './tracing.ts';
import type { Telemetry } from './tracing.ts';

const slot = Symbol.for('devastion.pi.telemetry.v1');
const owner: typeof globalThis & { [slot]?: State } = globalThis;
const deadlineMs = 1500;

type State = {
  ready: Promise<Runtime | undefined>;
  flushing?: Promise<void> | undefined;
  closed?: Promise<void>;
};

type Runtime = {
  telemetry: Telemetry;
  flush: () => Promise<void>;
  shutdown: () => Promise<void>;
};

export function telemetryEnabled(): boolean {
  return (
    (process.env.PI_TELEMETRY ?? '1') === '1' &&
    process.env.OTEL_SDK_DISABLED?.trim().toLowerCase() !== 'true' &&
    !process.env.OTEL_CONFIG_FILE
  );
}

function exportSignal(signal: 'TRACES' | 'METRICS'): boolean {
  const env = process.env;
  const exporter = env[`OTEL_${signal}_EXPORTER`]?.trim() || 'otlp';
  if (exporter === 'console') {
    return true;
  }
  if (exporter !== 'otlp') {
    return false;
  }
  const endpoint =
    env[`OTEL_EXPORTER_OTLP_${signal}_ENDPOINT`]?.trim() ||
    env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  const protocol =
    env[`OTEL_EXPORTER_OTLP_${signal}_PROTOCOL`]?.trim() ||
    env.OTEL_EXPORTER_OTLP_PROTOCOL?.trim() ||
    'http/protobuf';
  if (!endpoint || !['http/protobuf', 'http/json', 'grpc'].includes(protocol)) {
    return false;
  }
  try {
    const url = new URL(endpoint);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

async function start(
  traces: boolean,
  measurements: boolean,
): Promise<Runtime | undefined> {
  const { startNodeSdk } = await import('@opentelemetry/sdk-node');
  const previousTracer = tracerDelegate();
  const previousMeter = metrics.getMeterProvider();
  const serviceName = process.env.OTEL_SERVICE_NAME?.trim();
  const sdk = startNodeSdk({
    logLevel: 'none',
    logRecordProcessors: [],
    resourceDetectors: [],
    propagators: [new W3CTraceContextPropagator()],
    ...(serviceName
      ? { resourceAttributes: { 'service.name': serviceName } }
      : null),
    ...(traces ? null : { spanProcessors: [] }),
    ...(measurements ? null : { metricReaders: [] }),
    views: [{ instrumentName: '*', aggregationCardinalityLimit: 32 }],
  });
  const tracer = tracerDelegate();
  const meter = metrics.getMeterProvider();
  const ownsTraces = traces && tracer !== previousTracer;
  const ownsMetrics = measurements && meter !== previousMeter;
  if (!ownsTraces && !ownsMetrics) {
    await bounded(() => sdk.shutdown());
    return undefined;
  }
  process.once('beforeExit', () => {
    void shutdownTelemetry();
  });
  return {
    telemetry: createTelemetry(
      ownsTraces
        ? tracer.getTracer(scope)
        : new ProxyTracerProvider().getTracer(scope),
      ownsMetrics ? meter.getMeter(scope) : createNoopMeter(),
    ),
    async flush() {
      await Promise.allSettled([
        ownsTraces ? forceFlush(tracer) : undefined,
        ownsMetrics ? forceFlush(meter) : undefined,
      ]);
    },
    shutdown: () => sdk.shutdown(),
  };
}

function tracerDelegate(): TracerProvider {
  const provider = trace.getTracerProvider();
  return isProxy(provider) ? provider.getDelegate() : provider;
}

function isProxy(
  provider: TracerProvider,
): provider is TracerProvider & { getDelegate(): TracerProvider } {
  return (
    'getDelegate' in provider && typeof provider.getDelegate === 'function'
  );
}

type Flushable = { forceFlush(): Promise<void> };

function isFlushable(
  provider: TracerProvider | MeterProvider,
): provider is (TracerProvider | MeterProvider) & Flushable {
  return 'forceFlush' in provider && typeof provider.forceFlush === 'function';
}

async function forceFlush(provider: TracerProvider | MeterProvider) {
  if (isFlushable(provider)) {
    await provider.forceFlush();
  }
}

export async function initializeTelemetry(): Promise<Telemetry | undefined> {
  if (!telemetryEnabled()) {
    return undefined;
  }
  if (!owner[slot]) {
    const traces = exportSignal('TRACES');
    const measurements = exportSignal('METRICS');
    if (!traces && !measurements) {
      return undefined;
    }
    owner[slot] = { ready: start(traces, measurements).catch(() => undefined) };
  }
  const state = owner[slot];
  const runtime = await state.ready;
  return state.closed ? undefined : runtime?.telemetry;
}

async function bounded(run: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, deadlineMs);
      }),
      run(),
    ]);
  } catch {
    return;
  } finally {
    clearTimeout(timer);
  }
}

export function flushTelemetry(): Promise<void> | undefined {
  const state = owner[slot];
  if (!state || state.closed) {
    return state?.closed;
  }
  state.flushing ??= bounded(async () => {
    await (await state.ready)?.flush();
  }).finally(() => {
    state.flushing = undefined;
  });
  return state.flushing;
}

export function shutdownTelemetry(): Promise<void> | undefined {
  const state = owner[slot];
  if (state) {
    state.closed ??= bounded(async () => {
      await (await state.ready)?.shutdown();
    });
  }
  return state?.closed;
}
