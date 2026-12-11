import type { JsonObject, JsonValue } from '@devastion/config';
import type { TelemetryOptions } from './config.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function tightenProject(
  part: JsonValue,
  below: TelemetryOptions,
): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const otlp = isObject(part.otlp) ? part.otlp : {};
  const content = isObject(part.content) ? part.content : {};
  const maxLength = content.maxLength;
  return {
    ...below,
    enabled: below.enabled && part.enabled !== false,
    content: {
      ...below.content,
      capture:
        content.capture === 'NO_CONTENT' ? 'NO_CONTENT' : below.content.capture,
      maxLength:
        typeof maxLength === 'number' &&
        Number.isInteger(maxLength) &&
        maxLength >= 1
          ? Math.min(below.content.maxLength, maxLength)
          : below.content.maxLength,
    },
    otlp: {
      ...below.otlp,
      enabled: below.otlp.enabled && otlp.enabled !== false,
      metrics: below.otlp.metrics && otlp.metrics !== false,
      logs: below.otlp.logs && otlp.logs !== false,
    },
  };
}
