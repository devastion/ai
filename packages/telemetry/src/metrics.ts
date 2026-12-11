import { keyValues, nanos } from './otlp.ts';
import type { HttpHeaders, Resource } from './otlp.ts';
import { numberAttribute } from './recorder.ts';
import type { Attributes, Span } from './recorder.ts';

const METRICS_INTERVAL_MS = 60_000;
const RETRY_DELAY_MS = 1000;
const DELTA_TEMPORALITY = 1;
const MS_PER_SECOND = 1000;

const INFERENCE_BUCKETS = [
  0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60,
];
const AGENT_BUCKETS = [
  0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200,
  21_600, 43_200, 86_400,
];

const INFERENCE_DURATION = 'gen_ai.client.inference.duration';
const TOOL_DURATION = 'gen_ai.execute_tool.duration';
const AGENT_DURATION = 'gen_ai.client.invoke_agent.duration';
const COST = 'pi.client.inference.cost';

const TOKEN_COUNTERS = [
  ['gen_ai.client.inference.usage.input_tokens', 'gen_ai.usage.input_tokens'],
  ['gen_ai.client.inference.usage.output_tokens', 'gen_ai.usage.output_tokens'],
  [
    'gen_ai.client.inference.usage.cache_read.input_tokens',
    'gen_ai.usage.cache_read.input_tokens',
  ],
  [
    'gen_ai.client.inference.usage.cache_write.input_tokens',
    'gen_ai.usage.cache_write.input_tokens',
  ],
  [
    'gen_ai.client.inference.usage.reasoning.output_tokens',
    'gen_ai.usage.reasoning.output_tokens',
  ],
] as const;

const INFERENCE_KEYS = [
  'gen_ai.operation.name',
  'gen_ai.provider.name',
  'gen_ai.request.model',
  'gen_ai.response.model',
  'error.type',
];

interface SumPoint {
  attributes: Attributes;
  value: number;
}

interface HistogramPoint {
  attributes: Attributes;
  counts: Array<number>;
  sum: number;
  count: number;
  min: number;
  max: number;
}

interface Series<P> {
  unit: string;
  points: Map<string, P>;
}

interface SumSeries extends Series<SumPoint> {
  integer: boolean;
}

interface HistogramSeries extends Series<HistogramPoint> {
  bounds: ReadonlyArray<number>;
}

interface MetricBase {
  name: string;
  unit: string;
  startMs: number;
  endMs: number;
}

interface SumMetric extends MetricBase {
  kind: 'sum';
  integer: boolean;
  points: Array<SumPoint>;
}

interface HistogramMetric extends MetricBase {
  kind: 'histogram';
  bounds: ReadonlyArray<number>;
  points: Array<HistogramPoint>;
}

export type MetricData = SumMetric | HistogramMetric;

function pick(attributes: Attributes, keys: ReadonlyArray<string>): Attributes {
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = attributes[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

function seriesKey(attributes: Attributes): string {
  return JSON.stringify(Object.entries(attributes));
}

export class MetricsAggregator {
  private readonly sums = new Map<string, SumSeries>();
  private readonly histograms = new Map<string, HistogramSeries>();
  private since: number;

  constructor(startMs: number) {
    this.since = startMs;
  }

  record(span: Span): void {
    const { attributes } = span;
    const seconds = (span.endTime - span.startTime) / MS_PER_SECOND;
    switch (attributes['gen_ai.operation.name']) {
      case 'chat': {
        const point = pick(attributes, INFERENCE_KEYS);
        for (const [name, key] of TOKEN_COUNTERS) {
          this.add(
            name,
            '{token}',
            true,
            point,
            numberAttribute(attributes, key),
          );
        }
        this.add(
          COST,
          '{USD}',
          false,
          point,
          numberAttribute(attributes, 'pi.cost.total'),
        );
        this.observe(INFERENCE_DURATION, INFERENCE_BUCKETS, point, seconds);
        break;
      }
      case 'execute_tool':
        this.observe(
          TOOL_DURATION,
          INFERENCE_BUCKETS,
          pick(attributes, ['gen_ai.tool.name', 'error.type']),
          seconds,
        );
        break;
      case 'invoke_agent':
        this.observe(
          AGENT_DURATION,
          AGENT_BUCKETS,
          pick(attributes, [
            'gen_ai.agent.name',
            'pi.subagent.definition',
            'error.type',
          ]),
          seconds,
        );
        break;
      default:
    }
  }

  collect(nowMs: number): Array<MetricData> | undefined {
    if (this.sums.size === 0 && this.histograms.size === 0) {
      return undefined;
    }
    const startMs = this.since;
    this.since = nowMs;
    const sums: Array<MetricData> = [...this.sums].map(([name, series]) => ({
      kind: 'sum',
      name,
      unit: series.unit,
      integer: series.integer,
      startMs,
      endMs: nowMs,
      points: [...series.points.values()],
    }));
    const histograms: Array<MetricData> = [...this.histograms].map(
      ([name, series]) => ({
        kind: 'histogram',
        name,
        unit: series.unit,
        bounds: series.bounds,
        startMs,
        endMs: nowMs,
        points: [...series.points.values()],
      }),
    );
    this.sums.clear();
    this.histograms.clear();
    return [...sums, ...histograms];
  }

  private add(
    name: string,
    unit: string,
    integer: boolean,
    attributes: Attributes,
    value: number,
  ): void {
    if (value <= 0) {
      return;
    }
    const series = this.sums.get(name) ?? {
      unit,
      integer,
      points: new Map<string, SumPoint>(),
    };
    this.sums.set(name, series);
    const key = seriesKey(attributes);
    const point = series.points.get(key) ?? { attributes, value: 0 };
    point.value += value;
    series.points.set(key, point);
  }

  private observe(
    name: string,
    bounds: ReadonlyArray<number>,
    attributes: Attributes,
    value: number,
  ): void {
    const series = this.histograms.get(name) ?? {
      unit: 's',
      bounds,
      points: new Map<string, HistogramPoint>(),
    };
    this.histograms.set(name, series);
    const key = seriesKey(attributes);
    const point = series.points.get(key) ?? {
      attributes,
      counts: Array.from({ length: bounds.length + 1 }, () => 0),
      sum: 0,
      count: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
    };
    series.points.set(key, point);
    const index = bounds.findIndex((bound) => value <= bound);
    point.counts[index === -1 ? bounds.length : index]++;
    point.sum += value;
    point.count++;
    point.min = Math.min(point.min, value);
    point.max = Math.max(point.max, value);
  }
}

function encodeMetric(metric: MetricData) {
  const base = {
    name: metric.name,
    unit: metric.unit,
  };
  if (metric.kind === 'sum') {
    return {
      ...base,
      sum: {
        aggregationTemporality: DELTA_TEMPORALITY,
        isMonotonic: true,
        dataPoints: metric.points.map((point) => ({
          attributes: keyValues(point.attributes),
          startTimeUnixNano: nanos(metric.startMs),
          timeUnixNano: nanos(metric.endMs),
          ...(metric.integer
            ? { asInt: String(point.value) }
            : { asDouble: point.value }),
        })),
      },
    };
  }
  return {
    ...base,
    histogram: {
      aggregationTemporality: DELTA_TEMPORALITY,
      dataPoints: metric.points.map((point) => ({
        attributes: keyValues(point.attributes),
        startTimeUnixNano: nanos(metric.startMs),
        timeUnixNano: nanos(metric.endMs),
        count: String(point.count),
        sum: point.sum,
        bucketCounts: point.counts.map(String),
        explicitBounds: [...metric.bounds],
        min: point.min,
        max: point.max,
      })),
    },
  };
}

export function encodeMetrics(
  data: ReadonlyArray<MetricData>,
  resource: Resource,
  scopeName: string,
) {
  return {
    resourceMetrics: [
      {
        resource: { attributes: keyValues({ ...resource }) },
        scopeMetrics: [
          {
            scope: { name: scopeName },
            metrics: data.map(encodeMetric),
          },
        ],
      },
    ],
  };
}

export type MetricsBody = ReturnType<typeof encodeMetrics>;

export function metricsPoster(
  url: string,
  headers: HttpHeaders,
  send: typeof fetch,
): (body: MetricsBody, signal?: AbortSignal) => Promise<string | undefined> {
  return async (body, signal) => {
    try {
      const response = await send(url, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        ...(signal && { signal }),
      });
      return response.ok ? undefined : `HTTP ${response.status}`;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
}

export interface ExportCounts {
  sent: number;
  dropped: number;
  failedBatches: number;
}

interface MetricsReaderOptions {
  aggregator: MetricsAggregator;
  encode: (data: ReadonlyArray<MetricData>) => MetricsBody;
  post: (
    body: MetricsBody,
    signal?: AbortSignal,
  ) => Promise<string | undefined>;
  onError: (reason: string) => void;
  intervalMs?: number;
}

export class MetricsReader {
  private readonly options: MetricsReaderOptions;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly exported: ExportCounts = {
    sent: 0,
    dropped: 0,
    failedBatches: 0,
  };

  constructor(options: MetricsReaderOptions) {
    this.options = options;
    this.timer = setInterval(() => {
      void this.flush();
    }, options.intervalMs ?? METRICS_INTERVAL_MS);
    this.timer.unref();
  }

  counts(): ExportCounts {
    return { ...this.exported };
  }

  async shutdown(signal: AbortSignal): Promise<void> {
    clearInterval(this.timer);
    await this.flush(signal);
  }

  private async flush(signal?: AbortSignal): Promise<void> {
    const data = this.options.aggregator.collect(Date.now());
    if (data === undefined) {
      return;
    }
    const body = this.options.encode(data);
    const points = data.reduce(
      (total, metric) => total + metric.points.length,
      0,
    );
    let reason = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) {
        if (signal?.aborted) {
          break;
        }
        await new Promise((resolve) => {
          setTimeout(resolve, RETRY_DELAY_MS);
        });
      }
      const failure = await this.options.post(body, signal);
      if (failure === undefined) {
        this.exported.sent += points;
        return;
      }
      reason = failure;
    }
    this.exported.dropped += points;
    this.exported.failedBatches++;
    this.options.onError(`${points} points dropped: ${reason}`);
  }
}
