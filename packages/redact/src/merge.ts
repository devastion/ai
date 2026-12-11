import type { JsonObject, JsonValue } from '@devastion/config';
import type { RedactOptions } from './config.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function tightenProject(
  part: JsonValue,
  below: RedactOptions,
): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  return {
    enabled: below.enabled || part.enabled === true,
    patterns: [
      ...below.patterns,
      ...(Array.isArray(part.patterns) ? part.patterns : []),
    ],
  };
}
