import { lstatSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { enabledDomains } from '../../apps/pi/config/domains.ts';
import { domains } from '../../domains/registry.ts';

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

export function discoverResources(
  root = join(import.meta.dirname, '../..'),
): Array<Resource> {
  const base = join(root, 'domains');
  const definitions = new Map<string, (typeof domains)[number]>(
    domains.map((item) => [item.name, item]),
  );
  if (definitions.size !== domains.length) {
    throw new Error('Duplicate domain name');
  }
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
  const enabledDomainNames: ReadonlySet<string> = new Set(enabledDomains);
  for (const { name, requires } of domains) {
    const dir = join(base, name);
    const enabled = enabledDomainNames.has(name);
    if (
      !/^[a-z][a-z0-9-]*$/.test(name) ||
      !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
    ) {
      throw new Error(`Invalid or missing domain: ${name}`);
    }
    for (const dependency of requires) {
      if (
        !definitions.has(dependency) ||
        dependency === name ||
        (enabled && !enabledDomainNames.has(dependency))
      ) {
        throw new Error(`Domain ${name} requires ${dependency}`);
      }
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

export function extensionPath(name: string): string {
  const resource = discoverResources().find(
    (item) => item.enabled && item.kind === 'extensions' && item.name === name,
  );
  if (!resource) {
    throw new Error(`Unavailable extension: ${name}`);
  }
  return entryPoint(resource);
}
