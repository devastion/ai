// JSON values parsed at the boundary, so callers never handle `any`.
export type Json = string | number | boolean | null | Array<Json> | JsonObject;
export interface JsonObject {
  [key: string]: Json;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON.parse that throws unless the text holds an object. */
export function parseObject(text: string): JsonObject {
  const value: unknown = JSON.parse(text);
  if (!isJsonObject(value)) {
    throw new Error(`expected a JSON object: ${text.slice(0, 200)}`);
  }
  return value;
}

export function str(value: Json | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function arr(value: Json | undefined): Array<Json> {
  return Array.isArray(value) ? value : [];
}

/** The JSON objects of a JSONL stream (such as `--mode json` output); other lines are skipped. */
export function parseJsonLines(text: string): Array<JsonObject> {
  return text
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('{'))
    .map((line) => parseObject(line));
}
