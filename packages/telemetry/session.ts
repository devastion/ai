import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { createNoopMeter, ProxyTracerProvider } from '@opentelemetry/api';

import { attachPiTelemetry } from './pi-adapter.ts';
import { createTelemetry, environmentContext, observe } from './tracing.ts';
import type { Completion, Outcome, RunTokens, Telemetry } from './tracing.ts';
import { safeName } from './usage.ts';

const tracked = new Map([
  ['pi.model.generate', 'model.request'],
  ['pi.tool.execute', 'tool'],
  ['pi.session.compact', 'compaction'],
  ['harness.subagent.dispatch', 'subagent'],
]);

export class RunTimeline {
  readonly since = Date.now();
  dropped = 0;
  readonly active = new Set<{ operation: string; started: number }>();
  readonly recent: Array<{
    operation: string;
    started: number;
    elapsed: number;
    outcome: Outcome;
    tokens: RunTokens | undefined;
  }> = [];

  begin(operation: string, label: string | undefined, started: number) {
    if (this.active.size >= 128) {
      this.dropped++;
      return undefined;
    }
    const entry = {
      operation: label ? `${operation}.${label}` : operation,
      started,
    };
    this.active.add(entry);
    return (outcome: Outcome, end: number, tokens?: RunTokens) => {
      if (!this.active.delete(entry)) {
        return;
      }
      this.recent.push({
        operation: entry.operation,
        started,
        elapsed: Math.max(0, end - started),
        outcome,
        tokens,
      });
      if (this.recent.length > 200) {
        this.recent.shift();
        this.dropped++;
      }
    };
  }
}

type Session = ExtensionContext['sessionManager'];
export type StoredRun = {
  operation: string;
  label: string | undefined;
  outcome: Outcome;
  durationMs: number;
  tokens: RunTokens | undefined;
  details: Completion | undefined;
  sessionId: string;
  cwd: string;
  timestamp: number;
  failureCategory?: string | undefined;
};
type Sink =
  | { exporter: Telemetry }
  | { timeline: RunTimeline }
  | { store: { record(run: StoredRun): void }; session: Session };

const slot = Symbol.for('devastion.pi.telemetry.sessions.v1');
const owner: typeof globalThis & {
  [slot]?: WeakMap<Session, ReturnType<typeof connect>>;
} = globalThis;
const sessions = (owner[slot] ??= new WeakMap());

export function sessionTelemetry(session: Session): Telemetry | undefined {
  return sessions.get(session)?.telemetry;
}

function connect(pi: Pick<ExtensionAPI, 'on' | 'events'>) {
  const sinks = new Set<Sink>();
  const noop = createTelemetry(
    new ProxyTracerProvider().getTracer('pi-local'),
    createNoopMeter(),
  );
  const exporter = () =>
    sinks.values().find((sink) => 'exporter' in sink)?.exporter ?? noop;
  const telemetry: Telemetry = {
    get metrics() {
      return exporter().metrics;
    },
    start(name, parent, options, localName) {
      const activity =
        observe(() => exporter().start(name, parent, options)) ??
        noop.start(name, parent, options);
      if (!activity) {
        return undefined;
      }
      const operation = tracked.get(name);
      if (!operation) {
        return activity;
      }
      const started = performance.now();
      const labels = options?.attributes;
      const toolOrModel =
        labels?.['gen_ai.tool.name'] ?? labels?.['gen_ai.request.model'];
      const label = safeName(
        localName ??
          (typeof toolOrModel === 'string' ? toolOrModel : undefined),
      );
      const ends = [...sinks].flatMap((sink) =>
        'timeline' in sink
          ? [sink.timeline.begin(operation, label, started)]
          : [],
      );
      let recorded = false;
      const finishLocal = (
        outcome: Outcome,
        finished: number,
        tokens?: RunTokens,
      ) => {
        for (const end of ends) {
          observe(() => end?.(outcome, finished, tokens));
        }
      };
      const recordRun = (
        outcome: Outcome,
        finished: number,
        tokens?: RunTokens,
        details?: Completion,
      ) => {
        if (recorded) {
          return;
        }
        recorded = true;
        for (const sink of sinks) {
          if ('store' in sink) {
            observe(() =>
              sink.store.record({
                operation,
                label,
                outcome,
                durationMs: Math.max(0, finished - started),
                tokens,
                details,
                sessionId: sink.session.getSessionId(),
                cwd: sink.session.getCwd(),
                timestamp: Date.now(),
                failureCategory: details?.failureCategory,
              }),
            );
          }
        }
      };
      return {
        ...activity,
        finishLocal,
        end(outcome = 'ok', record, endTime, tokens, details) {
          const finished = endTime ?? performance.now();
          finishLocal(outcome, finished, tokens);
          recordRun(outcome, finished, tokens, details);
          activity.end(outcome, record, endTime, tokens, details);
        },
      };
    },
  };
  return {
    sinks,
    telemetry,
    detach: attachPiTelemetry(pi, telemetry, environmentContext()),
  };
}

export function attachSessionTelemetry(
  pi: Pick<ExtensionAPI, 'on' | 'events'>,
  session: Session,
  sink: Sink,
) {
  let adapter = sessions.get(session);
  if (!adapter) {
    adapter = connect(pi);
    sessions.set(session, adapter);
  }
  const { sinks, detach } = adapter;
  sinks.add(sink);
  return () => {
    if (!sinks.has(sink)) {
      return;
    }
    if (sinks.size === 1) {
      detach();
      sessions.delete(session);
    }
    sinks.delete(sink);
  };
}
