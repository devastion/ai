import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';
import { stringify } from 'yaml';

import type { DomainDefinition } from '../../domains/registry.ts';
import { copyWithoutEvals } from './build.ts';
import { convertArguments, parseRole } from './role.ts';

/** The marketplace's name; Harnesses enable its plugins as `<domain>@<name>`. */
export const marketplaceName = 'devastion-ai';
const author = { name: 'Dimitar Banev', url: 'https://github.com/devastion' };
const license = 'MIT';

// Agent tool names to Claude Code tool names. A tool missing here has no
// Claude equivalent: it is dropped from the Claude agent and reported.
const claudeToolNames: Record<string, string> = {
  read: 'Read',
  grep: 'Grep',
  find: 'Glob',
  ls: 'Glob',
  edit: 'Edit',
  write: 'Write',
  bash: 'Bash',
  web_search: 'WebSearch',
  web_fetch: 'WebFetch',
};

/** The Claude name for an Agent tool, if Claude has one. */
function getClaudeTool(tool: string): string | undefined {
  return tool.startsWith('lsp_') ? 'LSP' : claudeToolNames[tool];
}

/** The Agent tools in `tools` that have no Claude name, so a Claude agent drops them. */
export function findDroppedTools(tools: ReadonlyArray<string>): Array<string> {
  return tools.filter((tool) => getClaudeTool(tool) === undefined);
}

/** A Role whose tools have no Claude equivalent, so its Claude agent lacks them. */
export interface DroppedTools {
  readonly domain: string;
  readonly role: string;
  readonly tools: ReadonlyArray<string>;
}

/** A Domain plugin's description, in both manifests and the marketplace. */
function describeDomain(name: string): string {
  return `The ${name} Domain`;
}

/**
 * The Claude agent for a Role: tools mapped to Claude names, skills
 * qualified with the plugin that ships them, and `effort` kept.
 */
function renderClaudeAgent(
  text: string,
  skillOwners: ReadonlyMap<string, string>,
): { text: string; dropped: ReadonlyArray<string> } {
  const { fields: role, tools, skills: roleSkills, body } = parseRole(text);
  const mapped = [
    ...new Set(tools.flatMap((tool) => getClaudeTool(tool) ?? [])),
  ];
  const skills = roleSkills.map((skill) => {
    const owner = skillOwners.get(skill);
    return owner ? `${owner}:${skill}` : skill;
  });
  const frontmatter = {
    name: role['name'],
    description: role['description'],
    ...(mapped.length > 0 && { tools: mapped.join(', ') }),
    ...(skills.length > 0 && { skills }),
    ...(role['effort'] !== undefined && { effort: role['effort'] }),
  };
  return {
    text: `---\n${stringify(frontmatter, { singleQuote: true })}---\n${body}`,
    dropped: findDroppedTools(tools),
  };
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Writes the Claude/Codex marketplace to `<root>/dist/marketplace`: one
 * plugin per Domain under `plugins/<domain>`, with a Claude and a Codex
 * manifest over shared `skills/`.
 */
export function buildMarketplace(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): { out: string; dropped: Array<DroppedTools> } {
  const resources = discoverResources(root, domains);
  const skillOwners = new Map(
    resources
      .filter(({ kind }) => kind === 'skills')
      .map(({ name, owner }) => [name, owner]),
  );
  const dropped: Array<DroppedTools> = [];
  const out = join(root, 'dist', 'marketplace');
  rmSync(out, { recursive: true, force: true });
  for (const { name, requires } of domains) {
    const plugin = join(out, 'plugins', name);
    const description = describeDomain(name);
    mkdirSync(plugin, { recursive: true });
    writeJson(join(plugin, '.claude-plugin', 'plugin.json'), {
      name,
      description,
      author,
      license,
      ...(requires.length > 0 && { dependencies: [...requires] }),
    });
    writeJson(join(plugin, '.codex-plugin', 'plugin.json'), {
      name,
      description,
      author,
      license,
      skills: './skills/',
    });
  }
  for (const { kind, owner, name, path } of resources) {
    const plugin = join(out, 'plugins', owner);
    if (kind === 'prompts') {
      const text = convertArguments(readFileSync(path, 'utf8'));
      mkdirSync(join(plugin, 'commands'), { recursive: true });
      writeFileSync(join(plugin, 'commands', `${name}.md`), text);
      continue;
    }
    if (kind === 'agents') {
      const agent = renderClaudeAgent(readFileSync(path, 'utf8'), skillOwners);
      mkdirSync(join(plugin, 'agents'), { recursive: true });
      writeFileSync(join(plugin, 'agents', `${name}.md`), agent.text);
      if (agent.dropped.length > 0) {
        dropped.push({ domain: owner, role: name, tools: agent.dropped });
      }
      continue;
    }
    copyWithoutEvals(path, join(plugin, kind, basename(path)));
  }
  writeJson(join(out, '.claude-plugin', 'marketplace.json'), {
    name: marketplaceName,
    owner: { name: author.name },
    description:
      "Dimitar's personal skills, commands and Roles, one plugin per Domain",
    plugins: domains.map(({ name }) => ({
      name,
      source: `./plugins/${name}`,
      description: describeDomain(name),
    })),
  });
  return { out, dropped };
}
