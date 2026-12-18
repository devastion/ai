import { lstatSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { domains, enabledDomains } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';

export const resourceKinds = [
  'skills',
  'prompts',
  'agents',
  'extensions',
] as const;
export type Resource = {
  kind: (typeof resourceKinds)[number];
  owner: string;
  name: string;
  path: string;
  enabled: boolean;
};

function entries(dir: string) {
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) {
    return [];
  }
  if (!stat.isDirectory()) {
    throw new Error(`Expected directory: ${dir}`);
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.'))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

function scan(
  dir: string,
  kind: Resource['kind'],
  owner: string,
  enabled: boolean,
): Array<Resource> {
  return entries(dir).flatMap((entry) => {
    const path = join(dir, entry.name);
    const suffix = kind === 'extensions' ? '.ts' : '.md';
    if (entry.isSymbolicLink()) {
      throw new Error(`Unexpected symlink: ${path}`);
    }
    if (kind === 'skills' || (kind === 'extensions' && entry.isDirectory())) {
      const file = join(path, kind === 'skills' ? 'SKILL.md' : 'index.ts');
      if (
        !entry.isDirectory() ||
        !lstatSync(file, { throwIfNoEntry: false })?.isFile()
      ) {
        throw new Error(`Missing entry point: ${file}`);
      }
    } else if (
      !entry.isFile() ||
      !entry.name.endsWith(suffix) ||
      entry.name.endsWith('.test.ts')
    ) {
      return [];
    }
    const name = entry.isDirectory() ? entry.name : basename(path, suffix);
    if (!/^[a-z][a-z0-9_-]*$/.test(name)) {
      throw new Error(`Invalid resource name: ${path}`);
    }
    return [{ kind, owner, name, path, enabled }];
  });
}

export interface DomainConfig {
  domains: ReadonlyArray<DomainDefinition>;
  enabledDomains: ReadonlyArray<string>;
}

function domainGraph(config: DomainConfig) {
  const definitions = new Map(config.domains.map((item) => [item.name, item]));
  if (definitions.size !== config.domains.length) {
    throw new Error('Duplicate domain name');
  }
  const enabled = new Set(config.enabledDomains);
  if (enabled.size !== config.enabledDomains.length) {
    throw new Error('Duplicate enabled domain');
  }
  for (const name of enabled) {
    if (!definitions.has(name)) {
      throw new Error(`Unknown enabled domain: ${name}`);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(domain: DomainDefinition) {
    if (visited.has(domain.name)) {
      return;
    }
    if (visiting.has(domain.name)) {
      throw new Error(
        `Circular domain dependency: ${[...visiting, domain.name].join(' -> ')}`,
      );
    }
    visiting.add(domain.name);
    for (const name of domain.requires) {
      const dependency = definitions.get(name);
      if (!dependency || (enabled.has(domain.name) && !enabled.has(name))) {
        throw new Error(`Domain ${domain.name} requires ${name}`);
      }
      visit(dependency);
    }
    visiting.delete(domain.name);
    visited.add(domain.name);
  }
  for (const domain of config.domains) {
    visit(domain);
  }
  return { definitions, enabled };
}

export function discoverResources(
  root = join(import.meta.dirname, '../..'),
  config: DomainConfig = { domains, enabledDomains },
): Array<Resource> {
  const base = join(root, 'domains');
  const { definitions, enabled: enabledDomainNames } = domainGraph(config);
  for (const entry of entries(base)) {
    if (entry.isDirectory() && !definitions.has(entry.name)) {
      throw new Error(`Unregistered domain: ${entry.name}`);
    }
  }
  const resources = scan(
    join(root, 'apps/pi/extensions'),
    'extensions',
    'global',
    true,
  );
  for (const { name } of config.domains) {
    const dir = join(base, name);
    const enabled = enabledDomainNames.has(name);
    if (
      !/^[a-z][a-z0-9-]*$/.test(name) ||
      !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
    ) {
      throw new Error(`Invalid or missing domain: ${name}`);
    }
    for (const kind of resourceKinds) {
      resources.push(...scan(join(dir, kind), kind, name, enabled));
    }
  }
  const seen = new Map<string, Resource>();
  for (const resource of resources) {
    const key = `${resource.kind}/${resource.name}`;
    const previous = seen.get(key);
    if (previous) {
      throw new Error(
        `Duplicate ${key} in ${previous.owner} and ${resource.owner}`,
      );
    }
    seen.set(key, resource);
  }
  return resources;
}

export function entryPoint({ kind, path }: Resource): string {
  if (kind === 'skills') {
    return join(path, 'SKILL.md');
  }
  if (kind === 'extensions' && !path.endsWith('.ts')) {
    return join(path, 'index.ts');
  }
  return path;
}

export function extensionPath(
  name: string,
  resources = discoverResources(),
): string {
  const resource = resources.find(
    (item) => item.enabled && item.kind === 'extensions' && item.name === name,
  );
  if (!resource) {
    throw new Error(`Unavailable extension: ${name}`);
  }
  return entryPoint(resource);
}
