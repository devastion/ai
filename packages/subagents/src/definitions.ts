import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

export type DefinitionSource = 'bundled' | 'user' | 'project';

export interface SubagentDefinition {
  name: string;
  description: string;
  tools: Array<string> | undefined;
  model: string | undefined;
  prompt: string;
  source: DefinitionSource;
}

export interface DefinitionLocations {
  bundled: ReadonlyArray<string>;
  userDir: string;
  projectDir: string | undefined;
}

type RawFrontmatter = {
  name?: unknown;
  description?: unknown;
  tools?: unknown;
  model?: unknown;
};

function toolList(value: unknown): Array<string> | undefined {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  const tools = raw
    .filter((tool): tool is string => typeof tool === 'string')
    .map((tool) => tool.trim())
    .filter((tool) => tool !== '');
  return tools.length > 0 ? tools : undefined;
}

export function parseDefinition(
  text: string,
  source: DefinitionSource,
): SubagentDefinition | undefined {
  const { frontmatter, body } = parseFrontmatter<RawFrontmatter>(text);
  const { name, description, tools, model } = frontmatter;
  if (
    typeof name !== 'string' ||
    name.trim() === '' ||
    typeof description !== 'string'
  ) {
    return undefined;
  }
  return {
    name: name.trim(),
    description: description.trim(),
    tools: toolList(tools),
    model:
      typeof model === 'string' && model.trim() !== ''
        ? model.trim()
        : undefined,
    prompt: body.trim(),
    source,
  };
}

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

function markdownFiles(dir: string): Array<string> {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.name.endsWith('.md') && !entry.isDirectory())
      .map((entry) => join(dir, entry.name))
      .toSorted();
  } catch {
    return [];
  }
}

function parseFiles(
  paths: ReadonlyArray<string>,
  source: DefinitionSource,
): Array<SubagentDefinition> {
  return paths.flatMap((path) => {
    const text = readFile(path);
    const definition =
      text === undefined ? undefined : parseDefinition(text, source);
    return definition === undefined ? [] : [definition];
  });
}

export function loadDefinitions(
  locations: DefinitionLocations,
): Array<SubagentDefinition> {
  const byName = new Map<string, SubagentDefinition>();
  const layers = [
    parseFiles(locations.bundled, 'bundled'),
    parseFiles(markdownFiles(locations.userDir), 'user'),
    locations.projectDir === undefined
      ? []
      : parseFiles(markdownFiles(locations.projectDir), 'project'),
  ];
  for (const definition of layers.flat()) {
    byName.set(definition.name, definition);
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}
