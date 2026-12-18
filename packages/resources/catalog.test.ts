import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { domains, enabledDomains } from '../../domains/registry.ts';
import { discoverResources } from './discovery.ts';

const docs = join(import.meta.dirname, '../../apps/docs/agent');
const catalog = readFileSync(join(docs, 'catalog.md'), 'utf8');
const sections = new Map(
  catalog
    .split(/^## /mu)
    .slice(1)
    .map((section) => [section.split('\n')[0], section]),
);
const enabled = new Set<string>(enabledDomains);

test('domain tables match activation and requirements', () => {
  for (const source of [
    catalog,
    readFileSync(join(docs, 'packages.md'), 'utf8'),
  ]) {
    const rows = source
      .split('\n')
      .filter((line) => /^\|[^|]+\|\s*(?:yes|no)\s*\|/u.test(line))
      .map((line) =>
        line
          .split('|')
          .slice(1, 4)
          .map((cell) =>
            cell
              .trim()
              .replace(/^\[([a-z-]+)\]\(#[a-z-]+\)$/u, '$1')
              .replace(/^—$/u, 'none'),
          ),
      );
    expect(rows).toEqual(
      domains.map(({ name, requires }) => [
        name,
        enabled.has(name) ? 'yes' : 'no',
        requires.join(', ') || 'none',
      ]),
    );
  }
});

test('every domain resource is documented under its owner', () => {
  for (const { owner, name, kind } of discoverResources()) {
    if (owner === 'global') {
      continue;
    }
    const label =
      kind === 'prompts'
        ? `/${name}`
        : kind === 'extensions'
          ? `${name}.ts`
          : name;
    const section = sections.get(owner) ?? '';
    expect(section, `${owner}/${kind}/${name}`).toMatch(
      new RegExp('`' + RegExp.escape(label) + '(?:`| )', 'u'),
    );
  }
});
