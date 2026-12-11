// Subagent definitions: Markdown files with frontmatter (name, description, tools, model) and the Subagent's system
// prompt as the body. Lookup order, lowest first: bundled, the user's `subagents/` config directory, a trusted
// project's `subagents/` directory; a later definition with the same name replaces an earlier one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

export type DefinitionSource = 'bundled' | 'user' | 'project';

export interface SubagentDefinition {
  name: string;
  description: string;
  /** Tool names the Subagent may use; undefined: every tool of the Agent. */
  tools: Array<string> | undefined;
  /** An alias (`fast`, `strong`) or a literal "provider/model"; undefined: the session's current model. */
  model: string | undefined;
  /** The body of the file: appended to the Subagent's system prompt. */
  prompt: string;
  source: DefinitionSource;
}

export interface DefinitionLocations {
  /** Paths of the files compiled into the binary. */
  bundled: ReadonlyArray<string>;
  userDir: string;
  /** The project's directory; undefined when the project is not trusted. */
  projectDir: string | undefined;
}

/** A type alias, not an interface: `parseFrontmatter` needs the implicit index signature. */
type RawFrontmatter = {
  name?: unknown;
  description?: unknown;
  tools?: unknown;
  model?: unknown;
};

/** `tools: read, grep` and `tools: [read, grep]` both name a list; anything else names none. */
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

/** The definition in `text`, or undefined when it has no name or no description. */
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

/** Every available definition, sorted by name, each name once: the highest source wins. */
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
