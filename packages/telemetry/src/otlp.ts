import type { AttributeValue, Attributes, Span } from './recorder.ts';

export interface Resource {
  'service.name': string;
  'service.version': string;
}

// OTLP/JSON (stable since OTLP 1.0): ids are hex strings, enums are integers,
// 64-bit integers are decimal strings.
const SPAN_KIND = { internal: 1, client: 3 } as const;
const STATUS_ERROR = 2;
const STATUS_UNSET = 0;
// Numbers that are fractional by nature, encoded as doubles even when whole.
const DOUBLE_KEYS = new Set(['pi.cost.total']);

type AnyValue =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { arrayValue: { values: Array<AnyValue> } };

function anyValue(key: string, value: AttributeValue): AnyValue {
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (typeof value === 'boolean') {
    return { boolValue: value };
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) && !DOUBLE_KEYS.has(key)
      ? { intValue: String(value) }
      : { doubleValue: value };
  }
  return { arrayValue: { values: value.map((v) => ({ stringValue: v })) } };
}

function keyValues(
  attributes: Readonly<Attributes>,
): Array<{ key: string; value: AnyValue }> {
  return Object.entries(attributes).map(([key, value]) => ({
    key,
    value: anyValue(key, value),
  }));
}

function nanos(ms: number): string {
  return `${BigInt(Math.round(ms)) * 1_000_000n}`;
}

export function encodeTraces(
  spans: ReadonlyArray<Span>,
  resource: Resource,
  scopeName: string,
) {
  return {
    resourceSpans: [
      {
        resource: { attributes: keyValues({ ...resource }) },
        scopeSpans: [
          {
            scope: { name: scopeName },
            spans: spans.map((span) => ({
              traceId: span.traceId,
              spanId: span.spanId,
              ...(span.parentSpanId !== undefined && {
                parentSpanId: span.parentSpanId,
              }),
              name: span.name,
              kind: SPAN_KIND[span.kind],
              startTimeUnixNano: nanos(span.startTime),
              endTimeUnixNano: nanos(span.endTime),
              attributes: keyValues(span.attributes),
              status: { code: span.error ? STATUS_ERROR : STATUS_UNSET },
            })),
          },
        ],
      },
    ],
  };
}

/** `OTEL_EXPORTER_OTLP_HEADERS`: comma-separated `key=value`, values URL-encoded. */
type HttpHeaders = Record<string, string>;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseHeaders(value: string | undefined) {
  return Object.fromEntries(
    (value ?? '').split(',').flatMap((pair) => {
      const at = pair.indexOf('=');
      const key = pair.slice(0, at).trim();
      return at > 0 && key !== ''
        ? [[key, decode(pair.slice(at + 1).trim())]]
        : [];
    }),
  ) satisfies HttpHeaders;
}

export function tracesUrl(endpoint: string): string {
  return `${endpoint.replace(/\/+$/, '')}/v1/traces`;
}

const BATCH_INTERVAL_MS = 5000;
const BATCH_SIZE = 512;
const MAX_QUEUE = 2048;
const RETRY_DELAY_MS = 1000;
const SHUTDOWN_FLUSH_MS = 2000;

export interface ExporterOptions {
  url: string;
  headers: HttpHeaders;
  resource: Resource;
  scopeName: string;
  /** Called with the reason when a batch is dropped. */
  onError: (reason: string) => void;
  fetch?: typeof fetch;
}

/**
 * Batches spans and POSTs them as OTLP/JSON. Never throws and never makes the
 * caller wait: a batch that fails twice, or spans beyond the queue limit, are
 * dropped and reported through `onError`.
 */
export class OtlpExporter {
  private queue: Array<Span> = [];
  private sending: Promise<void> | undefined;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly options: ExporterOptions;
  private readonly fetch: typeof fetch;

  constructor(options: ExporterOptions) {
    this.options = options;
    this.fetch = options.fetch ?? fetch;
    this.timer = setInterval(() => {
      this.send();
    }, BATCH_INTERVAL_MS);
    this.timer.unref();
  }

  add(span: Span): void {
    if (this.queue.length >= MAX_QUEUE) {
      this.options.onError(`queue full (${MAX_QUEUE} spans), dropping spans`);
      return;
    }
    this.queue.push(span);
    if (this.queue.length >= BATCH_SIZE) {
      this.send();
    }
  }

  /** Sends what is queued, giving up after `timeoutMs`; stops the timer. */
  async shutdown(timeoutMs = SHUTDOWN_FLUSH_MS): Promise<void> {
    clearInterval(this.timer);
    const signal = AbortSignal.timeout(timeoutMs);
    const deadline = new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => {
        resolve();
      });
    });
    const drain = (async (): Promise<void> => {
      await this.sending;
      while (this.queue.length > 0 && !signal.aborted) {
        await this.post(this.queue.splice(0, BATCH_SIZE), signal);
      }
    })();
    await Promise.race([drain, deadline]);
  }

  private send(): void {
    if (this.sending || this.queue.length === 0) {
      return;
    }
    const batch = this.queue.splice(0, BATCH_SIZE);
    this.sending = this.post(batch).finally(() => {
      this.sending = undefined;
    });
  }

  private async post(batch: Array<Span>, signal?: AbortSignal): Promise<void> {
    const body = JSON.stringify(
      encodeTraces(batch, this.options.resource, this.options.scopeName),
    );
    let reason = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, RETRY_DELAY_MS);
          if (!signal) {
            timer.unref();
          }
        });
      }
      try {
        const response = await this.fetch(this.options.url, {
          method: 'POST',
          headers: {
            ...this.options.headers,
            'content-type': 'application/json',
          },
          body,
          ...(signal && { signal }),
        });
        if (response.ok) {
          return;
        }
        reason = `HTTP ${response.status}`;
      } catch (error) {
        reason = error instanceof Error ? error.message : String(error);
      }
      if (signal?.aborted) {
        break;
      }
    }
    this.options.onError(`${batch.length} spans dropped: ${reason}`);
  }
}
