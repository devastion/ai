import { isRecord } from '@devastion/pi-lib';
import type { Tool } from '@earendil-works/pi-ai';

export type FunctionDeclaration = {
  name: string;
  description: string;
  parameters?: unknown;
  parametersJsonSchema?: unknown;
};

const EMPTY_SCHEMA = { type: 'object', properties: {} };

const META_KEYS = new Set([
  '$schema',
  '$id',
  '$anchor',
  '$dynamicAnchor',
  '$vocabulary',
  '$comment',
  '$defs',
  'definitions',
]);
/** Keywords the legacy OpenAPI `parameters` field (Claude) does not accept. */
const LEGACY_DROPPED = new Set([
  'additionalProperties',
  'patternProperties',
  'unevaluatedProperties',
  'propertyNames',
  'default',
  'examples',
]);
/** Keywords whose value is literal data, not a subschema. */
const DATA_KEYWORDS = new Set(['enum', 'const', 'required', 'type']);

function isDropped(key: string, legacy: boolean): boolean {
  return META_KEYS.has(key) || (legacy && LEGACY_DROPPED.has(key));
}

/** Gemini ignores `const` but honors `enum`. Returns a new object when it converts. */
function constToEnum(schema: Record<string, unknown>): Record<string, unknown> {
  const { const: value, ...rest } = schema;
  if (schema['enum'] === undefined && (typeof value === 'string' || typeof value === 'number')) {
    return { ...rest, enum: [value] };
  }
  return schema;
}

function cleanValue(key: string, value: unknown, recurse: (value: unknown) => unknown): unknown {
  if (key === 'properties' && isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, recurse(item)]));
  }
  return DATA_KEYWORDS.has(key) ? value : recurse(value);
}

/**
 * Cleans a tool schema for the wire. Meta declarations go; string and number `const` becomes a
 * one-value `enum`. With `legacy` (the `parameters` field Claude gets), keywords outside
 * OpenAPI 3.0 are dropped too. The keys of `properties` are property names, not keywords, so
 * they are kept whatever they are called.
 */
export function sanitizeSchema(schema: unknown, legacy: boolean): unknown {
  if (Array.isArray(schema)) {
    return schema.map((item: unknown) => sanitizeSchema(item, legacy));
  }
  if (!isRecord(schema)) {
    return schema;
  }
  function recurse(value: unknown): unknown {
    return sanitizeSchema(value, legacy);
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (!isDropped(key, legacy)) {
      result[key] = cleanValue(key, value, recurse);
    }
  }
  return constToEnum(result);
}

/** Gemini gets `parametersJsonSchema`; Claude behind Cloud Code Assist gets legacy `parameters`. */
export function convertTools(tools: readonly Tool[], legacy: boolean): FunctionDeclaration[] {
  return tools.map((tool) => {
    const raw: unknown = isRecord(tool.parameters) ? tool.parameters : EMPTY_SCHEMA;
    const schema = sanitizeSchema(raw, legacy);
    return {
      name: tool.name,
      description: tool.description,
      ...(legacy ? { parameters: schema } : { parametersJsonSchema: schema }),
    };
  });
}
