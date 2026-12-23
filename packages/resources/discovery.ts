import { lstatSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { domains as registry } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';

export const resourceKinds = ['skills', 'prompts', 'agents'] as const;
export type Resource = {
  kind: (typeof resourceKinds)[number];
  owner: string;
  name: string;
  path: string;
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
): Array<Resource> {
  return entries(dir).flatMap((entry) => {
    const path = join(dir, entry.name);
    const suffix = '.md';
    if (entry.isSymbolicLink()) {
      throw new Error(`Unexpected symlink: ${path}`);
    }
    if (kind === 'skills') {
      const file = join(path, 'SKILL.md');
      if (
        !entry.isDirectory() ||
        !lstatSync(file, { throwIfNoEntry: false })?.isFile()
      ) {
        throw new Error(`Missing entry point: ${file}`);
      }
    } else if (!entry.isFile() || !entry.name.endsWith(suffix)) {
      return [];
    }
    const name = entry.isDirectory() ? entry.name : basename(path, suffix);
    if (!/^[a-z][a-z0-9_-]*$/.test(name)) {
      throw new Error(`Invalid resource name: ${path}`);
    }
    return [{ kind, owner, name, path }];
  });
}

function domainGraph(domains: ReadonlyArray<DomainDefinition>) {
  const definitions = new Map(domains.map((item) => [item.name, item]));
  if (definitions.size !== domains.length) {
    throw new Error('Duplicate domain name');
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
      if (!dependency) {
        throw new Error(`Domain ${domain.name} requires ${name}`);
      }
      visit(dependency);
    }
    visiting.delete(domain.name);
    visited.add(domain.name);
  }
  for (const domain of domains) {
    visit(domain);
  }
  return definitions;
}

export function discoverResources(
  root = join(import.meta.dirname, '../..'),
  domains: ReadonlyArray<DomainDefinition> = registry,
): Array<Resource> {
  const base = join(root, 'domains');
  const definitions = domainGraph(domains);
  for (const entry of entries(base)) {
    if (entry.isDirectory() && !definitions.has(entry.name)) {
      throw new Error(`Unregistered domain: ${entry.name}`);
    }
  }
  const resources: Array<Resource> = [];
  for (const { name } of domains) {
    const dir = join(base, name);
    if (
      !/^[a-z][a-z0-9-]*$/.test(name) ||
      !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
    ) {
      throw new Error(`Invalid or missing domain: ${name}`);
    }
    for (const kind of resourceKinds) {
      resources.push(...scan(join(dir, kind), kind, name));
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
  return kind === 'skills' ? join(path, 'SKILL.md') : path;
}
