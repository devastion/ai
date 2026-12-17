import {
  defaultTextMapGetter,
  defaultTextMapSetter,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import type {
  Attributes,
  Context,
  Meter,
  Span,
  SpanOptions,
  Tracer,
} from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

import { createMetrics } from './metrics.ts';
import { observedCost, observedTokens } from './usage.ts';
import type { UsageCounts } from './usage.ts';

export type RunTokens = ReturnType<typeof observedTokens>;

export type Completion = {
  provider?: string | undefined;
  model?: string | undefined;
  cost?: number | undefined;
  source?: string | undefined;
  failureCategory?: string | undefined;
};

export type Outcome =
  | 'ok'
  | 'error'
  | 'cancelled'
  | 'not_executed'
  | 'incomplete';
export const outcomeKey = 'harness.outcome';

export type Operation =
  | 'harness.context.assemble'
  | 'harness.skill.resolve'
  | 'harness.memory.retrieve'
  | 'harness.permission.check'
  | 'harness.safety.check'
  | 'harness.evaluation.run';

const propagator = new W3CTraceContextPropagator();

// A child process started with TRACEPARENT (the OpenTelemetry environment
// carrier) continues its parent's trace instead of starting a new root.
export function environmentContext(env = process.env): Context {
  return propagator.extract(
    ROOT_CONTEXT,
    { traceparent: env.TRACEPARENT, tracestate: env.TRACESTATE },
    defaultTextMapGetter,
  );
}

export function injectContext(
  context: Context,
  carrier: Record<string, unknown>,
) {
  propagator.inject(context, carrier, defaultTextMapSetter);
}

export function observe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

export function createTelemetry(tracer: Tracer, meter: Meter) {
  const metrics = createMetrics(meter);
  function start(
    name: string,
    parent: Context = ROOT_CONTEXT,
    options?: SpanOptions,
    _localName?: string,
  ) {
    return observe(() => {
      const started = performance.now();
      const span = tracer.startSpan(name, options, parent);
      const context = trace.setSpan(parent, span);
      let ended = false;
      return {
        context,
        attributes: (attributes: Attributes) =>
          observe(() => span.setAttributes(attributes)),
        end(
          outcome: Outcome = 'ok',
          record?: (seconds: number, span: Span) => void,
          endTime?: number,
          _tokens?: RunTokens,
          _details?: Completion,
        ) {
          if (ended) {
            return;
          }
          ended = true;
          const finished = Math.max(started, endTime ?? performance.now());
          observe(() => record?.((finished - started) / 1000, span));
          observe(() => {
            span.setAttribute(outcomeKey, outcome);
            if (outcome !== 'ok') {
              span.setAttribute('error.type', outcome);
              span.setStatus({ code: SpanStatusCode.ERROR });
            }
          });
          observe(() => span.end(finished));
        },
      };
    });
  }
  return { start, metrics };
}

type SpanActivity = NonNullable<
  ReturnType<ReturnType<typeof createTelemetry>['start']>
>;
export type Activity = SpanActivity & {
  finishLocal?: (
    outcome: Outcome,
    end: number,
    tokens: RunTokens,
    details?: Completion,
  ) => void;
};
export type Telemetry = Omit<ReturnType<typeof createTelemetry>, 'start'> & {
  start: (
    ...args: Parameters<ReturnType<typeof createTelemetry>['start']>
  ) => Activity | undefined;
};

type ScopeOptions<T> = {
  parent?: Context | undefined;
  signal?: AbortSignal;
  outcome?: (result: T) => Outcome;
};

export function withSpan<T>(
  telemetry: Telemetry | undefined,
  name: Operation,
  run: (child: Context) => T,
  options?: ScopeOptions<T>,
): T {
  const parent = options?.parent ?? ROOT_CONTEXT;
  const span = telemetry?.start(name, parent);
  try {
    const result = run(span?.context ?? parent);
    span?.end(observe(() => options?.outcome?.(result)));
    return result;
  } catch (error) {
    span?.end(abortOutcome(options?.signal, error));
    throw error;
  }
}

export async function withSpanAsync<T>(
  telemetry: Telemetry | undefined,
  name: Operation,
  run: (child: Context) => Promise<T>,
  options?: ScopeOptions<T>,
): Promise<T> {
  const parent = options?.parent ?? ROOT_CONTEXT;
  const span = telemetry?.start(name, parent);
  try {
    const result = await run(span?.context ?? parent);
    span?.end(observe(() => options?.outcome?.(result)));
    return result;
  } catch (error) {
    span?.end(abortOutcome(options?.signal, error));
    throw error;
  }
}

function abortOutcome(
  signal: AbortSignal | undefined,
  error: unknown,
): Outcome {
  return signal?.aborted ||
    (error instanceof Error && error.name === 'AbortError')
    ? 'cancelled'
    : 'error';
}

export function startSubagent(
  telemetry: Telemetry | undefined,
  parent?: Context,
  localName?: string,
) {
  const span = telemetry?.start(
    'harness.subagent.dispatch',
    parent,
    undefined,
    localName,
  );
  if (!telemetry || !span) {
    return {
      context: parent ?? ROOT_CONTEXT,
      end: (_outcome?: Outcome, _usage?: UsageCounts) => {},
    };
  }
  observe(() => telemetry.metrics.activeSubagents.add(1, {}, span.context));
  return {
    context: span.context,
    end: (outcome?: Outcome, usage?: UsageCounts) => {
      const cost = usage && observe(() => observedCost(usage));
      const tokens = usage && observe(() => observedTokens(usage));
      span.end(
        outcome,
        (_seconds, active) => {
          telemetry.metrics.activeSubagents.add(-1, {}, span.context);
          // Distinct names: the child's own spans in this trace already carry
          // pi.cost.usd, so summing that attribute must not count it twice.
          active.setAttributes({
            'pi.subagent.cost.usd': cost?.value,
            'pi.subagent.cost.source': cost?.source,
            'pi.subagent.usage.total_tokens': tokens?.total || undefined,
          });
        },
        undefined,
        tokens,
        { cost: cost?.value, source: cost?.source },
      );
    },
  };
}
