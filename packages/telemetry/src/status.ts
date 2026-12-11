import type { Layer } from '@devastion/config/extension';
import type { ExportCounts } from './otlp.ts';
import type { SessionTotals } from './recorder.ts';

export type ExportStatus =
  | { url: string; counts: ExportCounts }
  | { url?: undefined; turnedOffIn: Layer | undefined };

export interface RecordingStatus {
  traceId: string;
  parentSpanId: string | undefined;
  file: string;
  export: ExportStatus;
  totals: SessionTotals;
}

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

export function withoutQuery(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.replace(/[?#].*$/, '');
  }
}

function exportValue(status: ExportStatus): string {
  if (status.url === undefined) {
    return off(status.turnedOffIn);
  }
  const { sent, dropped, failedBatches } = status.counts;
  return `${status.url} · ${count(sent)} spans sent, ${count(dropped)} dropped, ${count(failedBatches)} failed batches`;
}

function totalsValue(totals: SessionTotals): string {
  return [
    `${count(totals.runs)} runs`,
    `${count(totals.modelCalls)} model calls`,
    `${count(totals.inputTokens)} tokens in`,
    `${count(totals.outputTokens)} out`,
    `$${totals.cost.toFixed(4)}`,
    `${count(totals.toolCalls)} tool calls`,
  ].join(' · ');
}

export function offLines(turnedOffIn: Layer | undefined): Array<string> {
  return [`Telemetry: ${off(turnedOffIn)}`];
}

export function recordingLines(status: RecordingStatus): Array<string> {
  const linked =
    status.parentSpanId === undefined
      ? ''
      : ` (linked to parent span ${status.parentSpanId})`;
  return [
    'Telemetry: on',
    row('Trace', `${status.traceId}${linked}`),
    row('File', status.file),
    row('Export', exportValue(status.export)),
    row('Session', totalsValue(status.totals)),
  ];
}
