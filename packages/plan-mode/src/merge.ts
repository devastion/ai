import type { JsonObject, JsonValue } from '@devastion/config';
import type { PlanModeOptions } from './config.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function tightenProject(
  part: JsonValue,
  below: PlanModeOptions,
): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const tools = part.tools;
  return {
    enabled: typeof part.enabled === 'boolean' ? part.enabled : below.enabled,
    tools: Array.isArray(tools)
      ? below.tools.filter((tool) => tools.includes(tool))
      : below.tools,
  };
}
