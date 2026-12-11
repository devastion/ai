import type { JsonObject, JsonValue } from '@devastion/config';
import type { TelemetryOptions } from './config.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// A project file may only turn recording or export off: it never chooses where
// Telemetry goes (endpoint, headers) or how long it is kept.
export function tightenProject(
  part: JsonValue,
  below: TelemetryOptions,
): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const otlp = isObject(part.otlp) ? part.otlp : {};
  return {
    ...below,
    enabled: below.enabled && part.enabled !== false,
    otlp: {
      ...below.otlp,
      enabled: below.otlp.enabled && otlp.enabled !== false,
    },
  };
}
