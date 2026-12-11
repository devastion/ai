// Generates the docs pages that come from the agent config: one page per shipped first-party extension (its README
// plus an options table from its src/config.ts schema) and site.json, which .vitepress/config.ts reads for the agent's
// names and the sidebar. The docs describe the first agent in apps/agents/agent.config.ts.
// Usage: node apps/docs/scripts/gen-pages.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  isJsonObject,
  parseJson,
  runMain,
  ScriptError,
} from '../../agents/scripts/cli.ts';
import type { JsonValue } from '../../agents/scripts/cli.ts';
import {
  loadAgents,
  loadExtensionModules,
} from '../../agents/scripts/resolve-config.ts';

const DOCS_DIR = join(import.meta.dirname, '..');
/** Generated, gitignored: the extension pages and the data .vitepress/config.ts reads. */
const EXTENSIONS_DIR = join(DOCS_DIR, 'extensions');
const SITE_FILE = join(DOCS_DIR, '.vitepress/site.json');

/** A schema's type in TypeScript-like notation, for the options table. */
function typeOf(schema: JsonValue): string {
  if (!isJsonObject(schema)) {
    return 'unknown';
  }
  if ('const' in schema) {
    return JSON.stringify(schema.const);
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map((item) => typeOf(item)).join(' | ');
  }
  if (schema.type === 'array') {
    const item = typeOf(schema.items ?? {});
    return item.includes('|') ? `(${item})[]` : `${item}[]`;
  }
  if (schema.type === 'object' && isJsonObject(schema.patternProperties)) {
    const [value] = Object.values(schema.patternProperties);
    return `Record<string, ${typeOf(value ?? {})}>`;
  }
  return typeof schema.type === 'string' ? schema.type : 'unknown';
}

/** Text safe inside a Markdown table cell. */
function cell(text: string): string {
  return text.replaceAll('|', String.raw`\|`).replaceAll(/\s*\n\s*/g, ' ');
}

/** One table row per option; an object with fixed properties becomes a row per property (`parent.child`). */
function optionRows(
  schema: JsonValue,
  values: JsonValue,
  prefix: string,
): Array<string> {
  const properties =
    isJsonObject(schema) && isJsonObject(schema.properties)
      ? Object.entries(schema.properties)
      : [];
  return properties.flatMap(([key, property]) => {
    const value = isJsonObject(values) ? values[key] : undefined;
    if (isJsonObject(property) && isJsonObject(property.properties)) {
      return optionRows(property, value ?? {}, `${prefix}${key}.`);
    }
    const description =
      isJsonObject(property) && typeof property.description === 'string'
        ? property.description
        : '';
    // A property of an optional object has no value when the object is unset.
    const shown =
      value === undefined ? 'none' : `\`${cell(JSON.stringify(value))}\``;
    return [
      `| \`${prefix}${key}\` | \`${cell(typeOf(property))}\` | ${shown} | ${cell(description).replaceAll('<', '&lt;')} |`,
    ];
  });
}

/** The options table of one extension; `values` are the agent's complete options (defaults and bundled values). */
function optionsTable(schema: JsonValue, values: JsonValue): string {
  const rows = optionRows(schema, values, '');
  if (rows.length === 0) {
    return 'None.';
  }
  return [
    '| Option | Type | Default | Description |',
    '| ------ | ---- | ------- | ----------- |',
    ...rows,
  ].join('\n');
}

runMain(async () => {
  const { scope, agents } = await loadAgents();
  const [agent] = agents;
  if (agent === undefined) {
    throw new ScriptError('apps/agents/agent.config.ts defines no agents');
  }
  const modules = await loadExtensionModules(scope);

  rmSync(EXTENSIONS_DIR, { recursive: true, force: true });
  mkdirSync(EXTENSIONS_DIR, { recursive: true });
  const extensions: Array<string> = [];
  for (const extension of agent.extensions) {
    const mod =
      extension.configName === undefined
        ? undefined
        : modules.get(extension.configName);
    if (mod === undefined) {
      continue;
    }
    const page = join(EXTENSIONS_DIR, `${mod.name}.md`);
    const readme = join(dirname(mod.configPath), '../README.md');
    // The schema as plain JSON: TypeBox schemas carry symbol keys.
    const schema = parseJson(JSON.stringify(mod.schema));
    writeFileSync(
      page,
      [
        `<!--@include: ${relative(dirname(page), readme)}-->`,
        '',
        '## Options',
        '',
        `Key \`${mod.name}\` in \`extensions.json\`. Defaults include the values ${agent.name} ships.`,
        '',
        optionsTable(schema, agent.extensionSettings[mod.name] ?? {}),
        '',
      ].join('\n'),
    );
    extensions.push(mod.name);
  }

  const site = {
    agent: {
      name: agent.name,
      configDir: agent.configDir,
      xdgName: agent.xdgName,
      envAgentDir: agent.envAgentDir,
    },
    agents: agents.map((item) => item.name),
    extensions,
  };
  writeFileSync(SITE_FILE, `${JSON.stringify(site, null, 2)}\n`);
});
