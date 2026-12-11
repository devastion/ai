#!/usr/bin/env node
import { readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import {
  isJsonObject,
  parseArgs,
  readJsonObject,
  ROOT,
  runMain,
  ScriptError,
} from '../../../apps/agents/scripts/cli.ts';

const USAGE = 'usage: node integrations/hammerspoon/scripts/check-spoon.ts';
const PACKAGE = join(import.meta.dirname, '..');
const SCHEMA = join(PACKAGE, 'schema/spoon.schema.json');
const SPOON_SUFFIX = '.spoon2';

interface FieldSchema {
  type: string;
  pattern: string;
  description: string;
}

interface Schema {
  required: Array<string>;
  properties: Map<string, FieldSchema>;
}

function readSchema(): Schema {
  const schema = readJsonObject(SCHEMA);
  const properties = isJsonObject(schema.properties) ? schema.properties : {};
  return {
    required: Array.isArray(schema.required)
      ? schema.required.filter((name) => typeof name === 'string')
      : [],
    properties: new Map(
      Object.entries(properties).flatMap(([name, field]) =>
        isJsonObject(field) &&
        typeof field.type === 'string' &&
        typeof field.pattern === 'string' &&
        typeof field.description === 'string'
          ? [
              [
                name,
                {
                  type: field.type,
                  pattern: field.pattern,
                  description: field.description,
                },
              ],
            ]
          : [],
      ),
    ),
  };
}

function checkSpoon(
  { required, properties }: Schema,
  dir: string,
): Array<string> {
  const manifest = readJsonObject(join(dir, 'spoon.json'));
  const problems = required
    .filter((name) => !(name in manifest))
    .map((name) => `missing "${name}"`);
  for (const [name, value] of Object.entries(manifest)) {
    const field = properties.get(name);
    if (field === undefined) {
      problems.push(`"${name}" is not a spoon.json field Hammerspoon 2 knows`);
    } else if (typeof value !== field.type) {
      problems.push(`"${name}" must be a ${field.type}`);
    } else if (
      typeof value === 'string' &&
      !new RegExp(field.pattern, 'u').test(value)
    ) {
      problems.push(`"${name}" is invalid: ${field.description}`);
    }
  }
  const dirName = basename(dir, SPOON_SUFFIX);
  if (manifest.name !== dirName) {
    problems.push(`name must be "${dirName}", the directory's name`);
  }
  return problems;
}

runMain(() => {
  parseArgs(USAGE, {});
  const schema = readSchema();
  const problems = readdirSync(PACKAGE)
    .filter((entry) => entry.endsWith(SPOON_SUFFIX))
    .flatMap((entry) =>
      checkSpoon(schema, join(PACKAGE, entry)).map(
        (problem) =>
          `${relative(ROOT, join(PACKAGE, entry, 'spoon.json'))}: ${problem}`,
      ),
    );
  if (problems.length > 0) {
    throw new ScriptError(problems.join('\n'));
  }
});
