import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';
import type { Resource } from '@devastion/resources/discovery';

import type { DomainDefinition } from '../../domains/registry.ts';

const newKinds = ['domain', 'skill', 'prompt', 'role'] as const;
type NewKind = (typeof newKinds)[number];

function isNewKind(value: string): value is NewKind {
  return newKinds.some((kind) => kind === value);
}

const directories: Record<Exclude<NewKind, 'domain'>, Resource['kind']> = {
  skill: 'skills',
  prompt: 'prompts',
  role: 'agents',
};

const newUsage =
  'Usage: ai new <domain|skill|prompt|role> <name> [--domain <domain>]';

function describePlaceholder(name: string): string {
  return `Describe what ${name} does and when to use it.`;
}

/** The files a new resource needs, relative to its Domain directory. */
function scaffold(
  kind: Exclude<NewKind, 'domain'>,
  name: string,
): Record<string, string> {
  switch (kind) {
    case 'skill':
      return {
        [`skills/${name}/SKILL.md`]: `---\nname: ${name}\ndescription: ${describePlaceholder(name)}\n---\n\n# ${name}\n`,
        [`skills/${name}/evals/evals.json`]: `${JSON.stringify({ skill_name: name, evals: [] }, null, 2)}\n`,
        [`skills/${name}/evals/triggers.json`]: '[]\n',
      };
    case 'prompt':
      return {
        [`prompts/${name}.md`]: `---\ndescription: ${describePlaceholder(name)}\n---\n\n$ARGUMENTS\n`,
      };
    case 'role':
      return {
        [`agents/${name}.md`]: `---\nname: ${name}\ndescription: ${describePlaceholder(name)}\ntools:\n  - read\n  - grep\n  - find\n  - ls\nskills: []\neffort: medium\n---\n\n# ${name}\n`,
      };
  }
}

/** Adds `name` to the registry in `domains/registry.ts`, in name order. */
function register(root: string, name: string): void {
  const file = join(root, 'domains', 'registry.ts');
  const lines = readFileSync(file, 'utf8').split('\n');
  const end = lines.findIndex((line) => line.startsWith('] as const'));
  if (end === -1) {
    throw new Error(`Cannot find the domains list in ${file}`);
  }
  const start = lines.findIndex((line) =>
    line.startsWith('export const domains'),
  );
  const after = lines.findIndex(
    (line, index) =>
      index > start &&
      index < end &&
      (/name: '([^']+)'/.exec(line)?.[1] ?? '') > name,
  );
  lines.splice(
    after === -1 ? end : after,
    0,
    `  { name: '${name}', requires: [] },`,
  );
  writeFileSync(file, lines.join('\n'));
}

function parseNewArgs(args: ReadonlyArray<string>): {
  kind: NewKind;
  name: string;
  domain: string | undefined;
} {
  const rest = [...args];
  const flag = rest.indexOf('--domain');
  const domain = flag === -1 ? undefined : rest.splice(flag, 2)[1];
  const [kind, name, ...extra] = rest;
  if (
    kind === undefined ||
    !isNewKind(kind) ||
    name === undefined ||
    extra.length > 0 ||
    (flag !== -1 && domain === undefined)
  ) {
    throw new Error(newUsage);
  }
  return { kind, name, domain };
}

/**
 * Scaffolds a Domain, skill, prompt or Role under `root` that passes
 * `ai check`, and returns the paths written. Never overwrites a resource.
 */
export function createResource(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
  args: ReadonlyArray<string>,
): Array<string> {
  const { kind, name, domain } = parseNewArgs(args);
  if (!/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new Error(
      `Invalid name: ${name} (use lowercase letters, digits and -)`,
    );
  }
  if (kind === 'domain') {
    const dir = join(root, 'domains', name);
    if (existsSync(dir) || domains.some((item) => item.name === name)) {
      throw new Error(`Domain ${name} already exists`);
    }
    register(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.gitkeep'), '');
    return [dir];
  }
  if (domain === undefined) {
    throw new Error(`ai new ${kind} needs --domain <domain>`);
  }
  if (!domains.some((item) => item.name === domain)) {
    throw new Error(`Unknown domain: ${domain}`);
  }
  const directory = directories[kind];
  const clash = discoverResources(root, domains).find(
    (resource) => resource.kind === directory && resource.name === name,
  );
  if (clash) {
    throw new Error(`${directory}/${name} already exists in ${clash.owner}`);
  }
  return Object.entries(scaffold(kind, name)).map(([path, text]) => {
    const file = join(root, 'domains', domain, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: 'wx' });
    return file;
  });
}
