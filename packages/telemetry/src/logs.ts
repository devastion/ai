import { keyValues, nanos } from './otlp.ts';
import type { Resource } from './otlp.ts';
import type { Attributes, Span } from './recorder.ts';

const EVENT_NAME = 'gen_ai.client.inference.operation.details';
const DEBUG_SEVERITY = 5;
const COPIED_KEYS = new Set([
  'gen_ai.operation.name',
  'gen_ai.provider.name',
  'gen_ai.request.model',
  'gen_ai.response.model',
  'gen_ai.conversation.id',
  'gen_ai.response.finish_reasons',
]);
const COPIED_PREFIX = 'gen_ai.usage.';

export interface LogRecord {
  timeUnixMs: number;
  traceId: string;
  spanId: string;
  eventName: typeof EVENT_NAME;
  attributes: Attributes;
}

function copiedAttributes(attributes: Attributes): Attributes {
  return Object.fromEntries(
    Object.entries(attributes).filter(
      ([key]) => COPIED_KEYS.has(key) || key.startsWith(COPIED_PREFIX),
    ),
  );
}

export function inferenceEvent(span: Span, content: Attributes): LogRecord {
  return {
    timeUnixMs: span.endTime,
    traceId: span.traceId,
    spanId: span.spanId,
    eventName: EVENT_NAME,
    attributes: { ...copiedAttributes(span.attributes), ...content },
  };
}

export function encodeLogs(
  records: ReadonlyArray<LogRecord>,
  resource: Resource,
  scopeName: string,
) {
  return {
    resourceLogs: [
      {
        resource: { attributes: keyValues({ ...resource }) },
        scopeLogs: [
          {
            scope: { name: scopeName },
            logRecords: records.map((record) => ({
              timeUnixNano: nanos(record.timeUnixMs),
              severityNumber: DEBUG_SEVERITY,
              severityText: 'DEBUG',
              eventName: record.eventName,
              traceId: record.traceId,
              spanId: record.spanId,
              attributes: keyValues(record.attributes),
            })),
          },
        ],
      },
    ],
  };
}
