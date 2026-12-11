import type { JsonValue } from '@devastion/config';
import type { AttributeValue, Span } from './recorder.ts';

export interface Resource {
  'service.name': string;
  'service.version': string;
  'service.instance.id'?: string;
}

const SPAN_KIND = { internal: 1, client: 3 } as const;
const STATUS_ERROR = 2;
const STATUS_UNSET = 0;
const DOUBLE_KEYS = new Set(['pi.cost.total']);

type AnyValue =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { arrayValue: { values: Array<AnyValue> } }
  | { kvlistValue: { values: Array<{ key: string; value: AnyValue }> } }
  | Record<string, never>;

function anyValue(key: string, value: AttributeValue | JsonValue): AnyValue {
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
  if (value === null) {
    return {};
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((v) => anyValue(key, v)) } };
  }
  return { kvlistValue: { values: keyValues(value) } };
}

export function keyValues(
  attributes: Readonly<Record<string, AttributeValue | JsonValue>>,
): Array<{ key: string; value: AnyValue }> {
  return Object.entries(attributes).map(([key, value]) => ({
    key,
    value: anyValue(key, value),
  }));
}

export function nanos(ms: number): string {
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

export type HttpHeaders = Record<string, string>;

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

export type Signal = 'traces' | 'metrics' | 'logs';

function withSignalPath(path: string, signal: Signal): string {
  return `${path.replace(/\/+$/, '')}/v1/${signal}`;
}

export function signalUrl(endpoint: string, signal: Signal): string {
  const url = URL.parse(endpoint);
  if (url === null || url.host === '') {
    return withSignalPath(endpoint, signal);
  }
  url.pathname = withSignalPath(url.pathname, signal);
  return url.href;
}

export function tracesUrl(endpoint: string): string {
  return signalUrl(endpoint, 'traces');
}

const BATCH_INTERVAL_MS = 5000;
const BATCH_SIZE = 512;
const MAX_QUEUE = 2048;
const RETRY_DELAY_MS = 1000;
export const SHUTDOWN_FLUSH_MS = 2000;

export interface ExporterOptions<T> {
  url: string;
  headers: HttpHeaders;
  encode: (batch: ReadonlyArray<T>) => object;
  unit?: string;
  onError: (reason: string) => void;
  fetch?: typeof fetch;
}

export interface ExportCounts {
  sent: number;
  dropped: number;
  failedBatches: number;
}

export class OtlpExporter<T = Span> {
  private queue: Array<T> = [];
  private readonly exported: ExportCounts = {
    sent: 0,
    dropped: 0,
    failedBatches: 0,
  };
  private sending: Promise<void> | undefined;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly options: ExporterOptions<T>;
  private readonly fetch: typeof fetch;

  constructor(options: ExporterOptions<T>) {
    this.options = options;
    this.fetch = options.fetch ?? fetch;
    this.timer = setInterval(() => {
      this.send();
    }, BATCH_INTERVAL_MS);
    this.timer.unref();
  }

  add(item: T): void {
    if (this.queue.length >= MAX_QUEUE) {
      this.exported.dropped++;
      this.options.onError(
        `queue full (${MAX_QUEUE} ${this.unit()}), dropping ${this.unit()}`,
      );
      return;
    }
    this.queue.push(item);
    if (this.queue.length >= BATCH_SIZE) {
      this.send();
    }
  }

  counts(): ExportCounts {
    return { ...this.exported };
  }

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

  private unit(): string {
    return this.options.unit ?? 'spans';
  }

  private async post(batch: Array<T>, signal?: AbortSignal): Promise<void> {
    const body = JSON.stringify(this.options.encode(batch));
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
          this.exported.sent += batch.length;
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
    this.exported.dropped += batch.length;
    this.exported.failedBatches++;
    this.options.onError(`${batch.length} ${this.unit()} dropped: ${reason}`);
  }
}
