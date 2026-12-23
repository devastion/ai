import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, sep } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';
import { parse, stringify } from 'yaml';

import type { DomainDefinition } from '../../domains/registry.ts';

const marketplaceName = 'devastion-ai';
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

function claudeTool(tool: string): string | undefined {
  return tool.startsWith('lsp_') ? 'LSP' : claudeToolNames[tool];
}

/** A Role whose tools have no Claude equivalent, so its Claude agent lacks them. */
export interface DroppedTools {
  domain: string;
  role: string;
  tools: Array<string>;
}

const frontmatterPattern = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringList(value: unknown): Array<string> {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * The Claude agent for a Role: tools mapped to Claude names, skills
 * qualified with the plugin that ships them, and `effort` kept.
 */
function claudeAgent(text: string, skillOwners: ReadonlyMap<string, string>) {
  const match = frontmatterPattern.exec(text);
  const value: unknown = match ? parse(match[1] ?? '') : {};
  const role = isRecord(value) ? value : {};
  const body = match ? text.slice(match[0].length) : text;
  const tools = stringList(role['tools']);
  const mapped = [...new Set(tools.flatMap((tool) => claudeTool(tool) ?? []))];
  const skills = stringList(role['skills']).map((skill) => {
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
    dropped: tools.filter((tool) => claudeTool(tool) === undefined),
  };
}

function writeJson(path: string, value: unknown) {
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
    const description = `The ${name} Domain`;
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
      // pi prompts take `$@`; Claude commands take `$ARGUMENTS`.
      const text = readFileSync(path, 'utf8').replaceAll('$@', '$ARGUMENTS');
      mkdirSync(join(plugin, 'commands'), { recursive: true });
      writeFileSync(join(plugin, 'commands', `${name}.md`), text);
      continue;
    }
    if (kind === 'agents') {
      const agent = claudeAgent(readFileSync(path, 'utf8'), skillOwners);
      mkdirSync(join(plugin, 'agents'), { recursive: true });
      writeFileSync(join(plugin, 'agents', `${name}.md`), agent.text);
      if (agent.dropped.length > 0) {
        dropped.push({ domain: owner, role: name, tools: agent.dropped });
      }
      continue;
    }
    // Skill evals are development fixtures, not part of the skill.
    cpSync(path, join(plugin, kind, basename(path)), {
      recursive: true,
      filter: (source) =>
        !`${source}${sep}`.startsWith(join(path, 'evals', '')),
    });
  }
  writeJson(join(out, '.claude-plugin', 'marketplace.json'), {
    name: marketplaceName,
    owner: { name: author.name },
    description:
      "Dimitar's personal skills, commands and Roles, one plugin per Domain",
    plugins: domains.map(({ name }) => ({
      name,
      source: `./plugins/${name}`,
      description: `The ${name} Domain`,
    })),
  });
  return { out, dropped };
}
