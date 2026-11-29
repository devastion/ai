/* oxlint-disable new-cap -- TypeBox's `Value` namespace exposes capitalised functions */
import { isRecord } from '@devastion/pi-lib';
import { Value } from 'typebox/value';

const MAX_ERRORS = 5;

/** The first errors of `value` against `schema`, as `<path>: <message>`; empty when it conforms. */
export function validateValue(schema: object, value: unknown): string[] {
  if (Value.Check(schema, value)) {
    return [];
  }
  return [...Value.Errors(schema, value)]
    .slice(0, MAX_ERRORS)
    .map((error) => `${error.instancePath === '' ? '/' : error.instancePath}: ${error.message}`);
}

function externalRef(node: unknown): string | undefined {
  if (Array.isArray(node)) {
    return node.map((item) => externalRef(item)).find((found) => found !== undefined);
  }
  if (!isRecord(node)) {
    return undefined;
  }
  const ref = node['$ref'];
  if (typeof ref === 'string' && !ref.startsWith('#')) {
    return ref;
  }
  return Object.values(node)
    .map((child) => externalRef(child))
    .find((found) => found !== undefined);
}

/** Why `schema` cannot be used as a result schema, or `undefined` when it can. */
export function schemaProblem(schema: unknown): string | undefined {
  if (!isRecord(schema) || schema['type'] !== 'object') {
    return 'root must be an object schema with type "object"';
  }
  if ('properties' in schema && !isRecord(schema['properties'])) {
    return '`properties` must be an object';
  }
  const ref = externalRef(schema);
  if (ref !== undefined) {
    return `external $ref ${ref} is not supported`;
  }
  try {
    Value.Check(schema, {});
  } catch (error: unknown) {
    return `schema does not compile: ${error instanceof Error ? error.message : String(error)}`;
  }
  return undefined;
}
