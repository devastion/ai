import { isRecord } from '@devastion/pi-lib';

const MAX_STRING = 120;
const JSON_INDENT = 2;

function cut(text: string): string {
  return text.length > MAX_STRING ? `${text.slice(0, MAX_STRING)}…` : text;
}

function scalar(value: unknown): string {
  if (typeof value === 'string') {
    return cut(value);
  }
  if (Array.isArray(value)) {
    return `[${String(value.length)} items]`;
  }
  if (isRecord(value)) {
    return '{…}';
  }
  return JSON.stringify(value);
}

function fieldLines(key: string, value: unknown): string[] {
  if (Array.isArray(value)) {
    return [`${key}:`, ...value.map((item, index) => `  ${String(index + 1)}. ${scalar(item)}`)];
  }
  return [`${key}: ${scalar(value)}`];
}

/** The schema name, then one `key: value` line per top-level field (arrays as numbered lists). */
export function summaryLines(schema: string, value: unknown): string[] {
  if (!isRecord(value)) {
    return [schema, scalar(value)];
  }
  return [schema, ...Object.entries(value).flatMap(([key, field]) => fieldLines(key, field))];
}

export function fullJson(value: unknown): string {
  return JSON.stringify(value, undefined, JSON_INDENT);
}
