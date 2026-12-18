import { readFileSync } from 'node:fs';

import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

import { domains } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';
import { discoverResources, entryPoint } from './discovery.ts';

export function checkedResources(
  resources = discoverResources(),
  definitions: ReadonlyArray<DomainDefinition> = domains,
) {
  for (const resource of resources) {
    const { kind, name, owner } = resource;
    if (kind === 'extensions') {
      continue;
    }
    const file = entryPoint(resource);
    const { frontmatter } = parseFrontmatter(readFileSync(file, 'utf8'));
    if (kind !== 'prompts' && frontmatter.name !== name) {
      throw new Error(`Expected name ${name} in ${file}`);
    }
    if (kind === 'skills') {
      continue;
    }
    const targetKind = kind === 'agents' ? 'skills' : 'agents';
    const value =
      kind === 'agents' ? frontmatter.skills : frontmatter.subagents;
    if (value === undefined) {
      continue;
    }
    const refs: Array<unknown> =
      typeof value === 'string'
        ? value.split(',')
        : Array.isArray(value)
          ? value
          : [];
    if (!refs.length) {
      throw new Error(`Invalid ${targetKind} in ${file}`);
    }
    for (const ref of refs) {
      const target = resources.find(
        (item) =>
          item.kind === targetKind &&
          typeof ref === 'string' &&
          item.name === ref.trim(),
      );
      if (!target || (resource.enabled && !target.enabled)) {
        throw new Error(`Missing ${targetKind}/${String(ref)} for ${file}`);
      }
      if (
        target.owner !== owner &&
        !definitions
          .find((domain) => domain.name === owner)
          ?.requires.some((name) => name === target.owner)
      ) {
        throw new Error(
          `Declare ${target.owner} as a dependency of ${owner} for ${file}`,
        );
      }
    }
  }
  return resources;
}
