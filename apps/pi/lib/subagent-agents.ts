import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';
import type { Resource } from '@devastion/resources/discovery';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import {
  CONFIG_DIR_NAME,
  getAgentDir,
  loadSkillsFromDir,
  parseFrontmatter,
  ProjectTrustStore,
} from '@earendil-works/pi-coding-agent';

import { isPathWithin } from './path.ts';
import { agentExportDir } from './workspace.ts';

function bundledDirectories(
  resources: Array<Resource>,
  kind: 'agents' | 'skills',
) {
  const dirs = new Set(
    resources
      .filter((item) => item.enabled && item.kind === kind)
      .map((item) => dirname(item.path)),
  );
  return [...dirs].map((dir) => ({ dir, root: undefined }));
}

const namePattern = /^[a-z\d][a-z\d_-]{0,63}$/iu;
const literalTool = /^[a-z\d_][a-z\d_.:-]*$/iu;
const bundledTools = new Set([
  'read',
  'grep',
  'find',
  'ls',
  'lsp_definition',
  'lsp_references',
  'lsp_hover',
  'lsp_symbols',
  'git_history',
  'web_search',
  'web_fetch',
  'docs_fetch',
  'github',
]);
const delegationTools = new Set(['subagent', 'subagents_enable', 'bg_wait']);
const thinkingLevels = [
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type Thinking = (typeof thinkingLevels)[number];

export function validAgentName(value: unknown): value is string {
  return typeof value === 'string' && namePattern.test(value);
}

function projectRoots(cwd: string, agentDir: string): Array<string> {
  if (!existsSync(join(agentDir, 'trust.json'))) {
    return [];
  }
  try {
    const trust = new ProjectTrustStore(agentDir);
    const roots: Array<string> = [];
    for (let dir = cwd; trust.get(dir) === true; dir = dirname(dir)) {
      roots.push(dir);
      if (dir === dirname(dir) || existsSync(join(dir, '.git'))) {
        break;
      }
    }
    return roots;
  } catch {
    return [];
  }
}

function entries(dir: string, projectRoot?: string) {
  try {
    if (projectRoot && !isPathWithin(projectRoot, realpathSync(dir))) {
      return [];
    }
    return readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return [];
    }
    throw new Error('Cannot read agent definitions.', { cause: error });
  }
}

type Definition = {
  frontmatter: Record<string, unknown>;
  body: string;
  path: string;
};

function* definitions(dir: string, projectRoot?: string) {
  for (const entry of entries(dir, projectRoot)) {
    if (
      !entry.name.endsWith('.md') ||
      !(entry.isFile() || entry.isSymbolicLink())
    ) {
      continue;
    }
    const filename = entry.name.slice(0, -3);
    let agent: Definition | undefined;
    try {
      const path = realpathSync(join(dir, entry.name));
      if (
        (projectRoot && !isPathWithin(projectRoot, path)) ||
        !statSync(path).isFile()
      ) {
        continue;
      }
      agent = { ...parseFrontmatter(readFileSync(path, 'utf8')), path };
    } catch {
      // Unreadable or malformed agent files are skipped rather than failing discovery.
    }
    yield { filename, agent };
  }
}

function definition(dir: string, name: string, projectRoot?: string) {
  const matches = new Map<string, Definition>();
  for (const { filename, agent } of definitions(dir, projectRoot)) {
    if (agent?.frontmatter.name === name) {
      matches.set(agent.path, agent);
    } else if (filename === name && !validAgentName(agent?.frontmatter.name)) {
      throw new Error(`Invalid definition for agent ${name}.`);
    }
  }
  if (matches.size > 1) {
    throw new Error(`Multiple definitions for agent ${name}.`);
  }
  return matches.values().next().value;
}

function list(value: unknown): Array<string> | undefined {
  if (value === undefined) {
    return [];
  }
  if (typeof value === 'string') {
    return value.trim() ? value.split(',').map((item) => item.trim()) : [];
  }
  if (
    Array.isArray(value) &&
    value.every((item): item is string => typeof item === 'string')
  ) {
    return value.map((item) => item.trim());
  }
  return undefined;
}

function isThinking(value: unknown): value is Thinking {
  return thinkingLevels.some((level) => level === value);
}

function skillPaths(
  names: Array<string>,
  agentDir: string,
  roots: Array<string>,
  resources: Array<Resource>,
) {
  const dirs = [
    ...roots.flatMap((root) => [
      { dir: join(root, CONFIG_DIR_NAME, 'skills'), root },
      { dir: join(root, '.agents', 'skills'), root },
    ]),
    { dir: join(agentDir, 'skills'), root: undefined },
    { dir: join(homedir(), '.agents', 'skills'), root: undefined },
    ...bundledDirectories(resources, 'skills'),
  ];
  const remaining = new Set(names);
  const paths = new Map<string, string>();
  for (const { dir, root } of dirs) {
    if (!remaining.size) {
      break;
    }
    if (!existsSync(dir) || (root && !isPathWithin(root, realpathSync(dir)))) {
      continue;
    }
    const matches = new Map<string, string>();
    for (const skill of loadSkillsFromDir({ dir, source: 'subagents' })
      .skills) {
      if (!remaining.has(skill.name) || skill.disableModelInvocation) {
        continue;
      }
      const file = realpathSync(skill.filePath);
      if (root && !isPathWithin(root, file)) {
        continue;
      }
      if (matches.has(skill.name) && matches.get(skill.name) !== file) {
        throw new Error(`Multiple definitions for skill ${skill.name}.`);
      }
      matches.set(skill.name, file);
    }
    for (const [name, path] of matches) {
      paths.set(name, path);
      remaining.delete(name);
    }
  }
  if (remaining.size) {
    throw new Error(
      `Unavailable subagent skills: ${[...remaining].join(', ')}.`,
    );
  }

  return [...new Set(names)].flatMap((name) => paths.get(name) ?? []);
}

function agentLocations(ctx: ExtensionContext, cwd: string) {
  const agentDir = resolve(getAgentDir());
  const trusted = ctx.isProjectTrusted();
  const roots = trusted ? projectRoots(cwd, agentDir) : [];
  const project = roots.find((root) =>
    statSync(join(root, CONFIG_DIR_NAME, 'agents'), {
      throwIfNoEntry: false,
    })?.isDirectory(),
  );
  const resources = discoverResources();
  const locations = [
    ...(project
      ? [{ dir: join(project, CONFIG_DIR_NAME, 'agents'), root: project }]
      : []),
    { dir: join(agentDir, 'agents'), root: undefined },
    ...bundledDirectories(resources, 'agents'),
  ];
  return { agentDir, trusted, roots, locations, resources };
}

export function agentNames(ctx: ExtensionContext, cwd: string) {
  const names = new Set<string>();
  for (const { dir, root } of agentLocations(ctx, cwd).locations) {
    for (const { filename, agent } of definitions(dir, root)) {
      const name = agent?.frontmatter.name ?? filename;
      if (validAgentName(name)) {
        names.add(name);
      }
    }
  }
  return [...names].toSorted();
}

export function resolveAgent(name: string, ctx: ExtensionContext, cwd: string) {
  if (!validAgentName(name)) {
    throw new Error('Invalid subagent name.');
  }
  const { agentDir, trusted, roots, locations, resources } = agentLocations(
    ctx,
    cwd,
  );
  let selected: ReturnType<typeof definition>;
  for (const { dir, root } of locations) {
    selected = definition(dir, name, root);
    if (selected) {
      break;
    }
  }
  if (!selected) {
    throw new Error(`Unknown agent: ${name}.`);
  }
  const { frontmatter, body } = selected;
  const { description, model, thinking, systemPromptMode } = frontmatter;
  const tools = list(frontmatter.tools);
  const skills = list(frontmatter.skills);
  const bundled =
    selected.path === join(agentExportDir, 'agents', `${name}.md`) ||
    resources.some(
      (resource) =>
        resource.kind === 'agents' && resource.path === selected.path,
    );
  if (bundled && tools?.some((tool) => !bundledTools.has(tool))) {
    throw new Error('Bundled agents may only use read-only tools.');
  }
  if (
    typeof description !== 'string' ||
    !description.trim() ||
    !body.trim() ||
    (model !== undefined &&
      (typeof model !== 'string' ||
        !model.trim() ||
        /[\s\p{Cc}]/u.test(model))) ||
    (thinking !== undefined && !isThinking(thinking)) ||
    (systemPromptMode !== undefined &&
      systemPromptMode !== 'replace' &&
      systemPromptMode !== 'append') ||
    !tools ||
    tools.some(
      (tool) => !literalTool.test(tool) || delegationTools.has(tool),
    ) ||
    !skills ||
    skills.some((skill) => !validAgentName(skill))
  ) {
    throw new Error(`Invalid definition or skill selection for agent ${name}.`);
  }
  return {
    agentDir,
    trusted,
    path: selected.path,
    model,
    thinking,
    body,
    systemPromptMode,
    tools,
    skills: skillPaths(skills, agentDir, roots, resources),
    resources,
  };
}
