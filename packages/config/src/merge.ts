export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | Array<JsonValue> | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}

export function isJsonObject(
  value: JsonValue | undefined,
): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item));
  }
  if (typeof value === 'object') {
    return Object.values(value).every((item) => isJsonValue(item));
  }
  return false;
}

/** JSON.parse, typed: throws a SyntaxError on invalid JSON. */
export function parseJson(text: string): JsonValue {
  const value: unknown = JSON.parse(text);
  if (!isJsonValue(value)) {
    throw new SyntaxError('not a JSON value');
  }
  return value;
}

/** A JSON copy of a value: drops functions and undefined, as writing it to a file would. */
export function toJson(value: unknown): JsonValue {
  const text = JSON.stringify(value);
  return text === undefined ? null : parseJson(text);
}

/** Deep-merges `override` over `base`: objects merge, everything else (arrays included) replaces. Inputs are not changed. */
export function deepMerge(
  base: JsonValue,
  override: JsonValue | undefined,
): JsonValue {
  if (override === undefined) {
    return structuredClone(base);
  }
  if (!isJsonObject(base) || !isJsonObject(override)) {
    return structuredClone(override);
  }
  const result: JsonObject = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    const current = result[key];
    result[key] =
      current === undefined
        ? structuredClone(value)
        : deepMerge(current, value);
  }
  return result;
}

export function deepEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isJsonObject(a) && isJsonObject(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key) => {
        const other = b[key];
        return other !== undefined && deepEqual(a[key], other);
      })
    );
  }
  return false;
}

export function errorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return String(error);
}
