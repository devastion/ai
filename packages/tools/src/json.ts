// Reading JSON that tools and scripts print: parsed into a checked type, with total accessors.
export type Json = string | number | boolean | null | Array<Json> | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}

function isJson(value: unknown): value is Json {
  if (
    value === null ||
    ['string', 'number', 'boolean'].includes(typeof value)
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item: unknown) => isJson(item));
  }
  return (
    typeof value === 'object' &&
    Object.values(value).every((item: unknown) => isJson(item))
  );
}

/** The JSON value in `text`, or undefined when it is not JSON. */
export function parseJson(text: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isJson(value) ? value : undefined;
  } catch {
    // Not JSON: the caller reports the raw output instead.
    return undefined;
  }
}

export function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function list(value: Json | undefined): Array<Json> {
  return Array.isArray(value) ? value : [];
}

export function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

export function num(value: Json | undefined): number {
  return typeof value === 'number' ? value : 0;
}
