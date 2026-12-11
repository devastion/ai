// Generates an agent's extensions.schema.json: the JSON Schema of extensions.json, for editors. One property per shipped
// first-party extension (its TypeBox schema, every property optional, since each file holds overrides), plus $schema.
// Imports only each extension's src/config.ts, never Pi.
// Usage: node apps/agents/scripts/gen-extensions-schema.ts --agent <name> --out <file>
import { writeFileSync } from 'node:fs';
import { isJsonObject, toJson } from '@devastion/config';
import type { JsonObject, JsonValue, ResolvedAgent } from '@devastion/config';
import { Value } from 'typebox/value';
import { parseArgs, runMain, ScriptError } from './cli.ts';
import { loadAgents, loadExtensionModules } from './resolve-config.ts';
import type { ExtensionModule } from './resolve-config.ts';

/** Whether a generated schema (such as extensions.schema.json) accepts `value`, checked by TypeBox. */
export function schemaAccepts(schema: JsonObject, value: JsonValue): boolean {
  return Value.Check(schema, value);
}

/** A copy of `schema` without `required`, at every level: an extensions.json layer may set any subset of options. */
function partial(schema: JsonValue): JsonValue {
  if (Array.isArray(schema)) {
    return schema.map((item) => partial(item));
  }
  if (!isJsonObject(schema)) {
    return schema;
  }
  const result: JsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'properties' && isJsonObject(value)) {
      // Option names, not keywords: an option may itself be called `required`.
      result[key] = Object.fromEntries(
        Object.entries(value).map(([name, item]) => [name, partial(item)]),
      );
    } else if (key !== 'required') {
      result[key] = partial(value);
    }
  }
  return result;
}

/** Writes an agent's extensions.schema.json to `out`; `modules` from loadExtensionModules. */
export function writeExtensionsSchema(
  agent: ResolvedAgent,
  modules: ReadonlyMap<string, ExtensionModule>,
  out: string,
): void {
  const properties: JsonObject = {
    $schema: {
      type: 'string',
      description: 'The JSON Schema of this file, for editors.',
    },
  };
  for (const extension of agent.extensions) {
    const mod =
      extension.configName === undefined
        ? undefined
        : modules.get(extension.configName);
    if (mod) {
      properties[mod.name] = partial(toJson(mod.schema));
    }
  }
  const schema: JsonObject = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: `${agent.name} extensions.json`,
    description: `Options of the extensions compiled into ${agent.name}. Keys of extensions it does not ship are allowed (and warned about).`,
    type: 'object',
    properties,
    additionalProperties: true,
  };
  writeFileSync(out, `${JSON.stringify(schema, null, 2)}\n`);
}

if (process.argv[1] === import.meta.filename) {
  runMain(async () => {
    const usage = 'usage: gen-extensions-schema.ts --agent <name> --out <file>';
    const { values } = parseArgs(usage, {
      options: { agent: { type: 'string' }, out: { type: 'string' } },
    });
    if (values.agent === undefined || values.out === undefined) {
      throw new ScriptError(usage, 2);
    }
    const { scope, agents } = await loadAgents([values.agent]);
    const modules = await loadExtensionModules(scope);
    writeExtensionsSchema(agents[0], modules, values.out);
  });
}
