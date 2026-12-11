import type { Layer } from '@devastion/config/extension';
import { CAPTURE_ENV } from './capture.ts';
import type { Capture } from './capture.ts';
import type { ExportCounts } from './otlp.ts';
import type { SessionTotals } from './recorder.ts';
import type { TraceContext } from './traceparent.ts';

export interface ExportStatus {
  url: string;
  counts: ExportCounts;
}

export interface RecordingStatus {
  trace: TraceContext;
  file: string;
  export: ExportStatus | undefined;
  metrics: ExportStatus | undefined;
  logs: ExportStatus | undefined;
  capture: Capture;
  totals: SessionTotals;
}

interface Noun {
  singular: string;
  plural: string;
}

const SPANS: Noun = { singular: 'span', plural: 'spans' };
const POINTS: Noun = { singular: 'point', plural: 'points' };
const RECORDS: Noun = { singular: 'record', plural: 'records' };

const LABEL_WIDTH = 10;

function row(label: string, value: string): string {
  return `${label.padEnd(LABEL_WIDTH)}${value}`;
}

function off(turnedOffIn: Layer | undefined): string {
  return turnedOffIn === undefined
    ? 'off'
    : `off (turned off in the ${turnedOffIn} config)`;
}

function count(value: number): string {
  return value.toLocaleString('en-US');
}

function counted(value: number, singular: string, plural: string): string {
  return `${count(value)} ${value === 1 ? singular : plural}`;
}

export function withoutQuery(url: string): string {
  const parsed = URL.parse(url);
  return parsed === null || parsed.host === ''
    ? url.replace(/[?#].*$/, '')
    : `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
}

function exportValue(status: ExportStatus | undefined, noun: Noun): string {
  if (status === undefined) {
    return 'off';
  }
  const { sent, dropped, failedBatches } = status.counts;
  return [
    `${status.url} · ${counted(sent, `${noun.singular} sent`, `${noun.plural} sent`)}`,
    `${count(dropped)} dropped`,
    counted(failedBatches, 'failed batch', 'failed batches'),
  ].join(', ');
}

function totalsValue(totals: SessionTotals): string {
  return [
    counted(totals.runs, 'run', 'runs'),
    counted(totals.modelCalls, 'model call', 'model calls'),
    counted(totals.inputTokens, 'token in', 'tokens in'),
    `${count(totals.outputTokens)} out`,
    `$${totals.cost.toFixed(4)}`,
    counted(totals.toolCalls, 'tool call', 'tool calls'),
  ].join(' · ');
}

export function offLines(turnedOffIn: Layer | undefined): Array<string> {
  return [`Telemetry: ${off(turnedOffIn)}`];
}

function contentValue(capture: Capture): string {
  const source = capture.source === 'option' ? 'the option' : CAPTURE_ENV;
  if (capture.setting === 'NO_CONTENT') {
    return capture.source === 'default' ? 'off' : `off (from ${source})`;
  }
  return `${capture.setting} (from ${source})`;
}

export function recordingLines(status: RecordingStatus): Array<string> {
  const { traceId, parentSpanId } = status.trace;
  const linked =
    parentSpanId === undefined
      ? ''
      : ` (linked to parent span ${parentSpanId})`;
  return [
    'Telemetry: on',
    row('Trace', `${traceId}${linked}`),
    row('File', status.file),
    row('Export', exportValue(status.export, SPANS)),
    row('Metrics', exportValue(status.metrics, POINTS)),
    row('Logs', exportValue(status.logs, RECORDS)),
    row('Content', contentValue(status.capture)),
    row('Session', totalsValue(status.totals)),
  ];
}
