import { readFileSync } from 'node:fs';

import { parse } from 'yaml';

import { domains } from '../../domains/registry.ts';
import type { DomainDefinition } from '../../domains/registry.ts';
import { discoverResources, entryPoint } from './discovery.ts';

// Example: "---\nname: demo\nskills: a, b\n---\nBody" -> { name: 'demo', skills: 'a, b' }
const frontmatterPattern = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readFrontmatter(file: string): Record<string, unknown> {
  const match = frontmatterPattern.exec(readFileSync(file, 'utf8'));
  const value: unknown = match ? parse(match[1] ?? '') : {};
  return isRecord(value) ? value : {};
}

export function checkedResources(
  resources = discoverResources(),
  definitions: ReadonlyArray<DomainDefinition> = domains,
) {
  for (const resource of resources) {
    const { kind, name, owner } = resource;
    const file = entryPoint(resource);
    const frontmatter = readFrontmatter(file);
    if (kind !== 'prompts' && frontmatter.name !== name) {
      throw new Error(`Expected name ${name} in ${file}`);
    }
    if (kind === 'skills') {
      continue;
    }
    const targetKind = kind === 'agents' ? 'skills' : 'agents';
    const value =
      kind === 'agents' ? frontmatter['skills'] : frontmatter['subagents'];
    if (value === undefined) {
      continue;
    }
    const refs: Array<unknown> =
      typeof value === 'string'
        ? value.split(',')
        : Array.isArray(value)
          ? value
          : [];
    // A Role lists its skills even when it has none: `skills: []`.
    if (!refs.length && !(kind === 'agents' && Array.isArray(value))) {
      throw new Error(`Invalid ${targetKind} in ${file}`);
    }
    for (const ref of refs) {
      const target = resources.find(
        (item) =>
          item.kind === targetKind &&
          typeof ref === 'string' &&
          item.name === ref.trim(),
      );
      if (!target) {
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
