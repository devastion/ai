// Generates an agent's extensions.schema.json: the JSON Schema of extensions.json, for editors. One property per shipped
// first-party extension (its TypeBox schema, every property optional, since each file holds overrides), plus $schema.
// Imports only each extension's src/config.ts, never Pi.
// Usage: node apps/agents/scripts/gen-extensions-schema.ts --agent <name> --out <file>
import { writeFileSync } from 'node:fs';
import { isJsonObject, toJson } from '@devastion/config';
import type { JsonObject, JsonValue } from '@devastion/config';
import {
  loadAgents,
  loadExtensionModules,
  parseArgs,
  runMain,
  UsageError,
} from './resolve-config.ts';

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
    if (key !== 'required') {
      result[key] = partial(value);
    }
  }
  return result;
}

runMain(async () => {
  const args = parseArgs(process.argv.slice(2), { values: ['--out'] });
  const out = args.values.get('--out');
  if (args.agents.length !== 1 || out === undefined) {
    throw new UsageError(
      'usage: gen-extensions-schema.ts --agent <name> --out <file>',
    );
  }
  const { scope, agents } = await loadAgents(args.agents);
  const agent = agents[0];
  const modules = await loadExtensionModules(scope);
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
});
