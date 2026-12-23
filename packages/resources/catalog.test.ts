import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { domains } from '../../domains/registry.ts';
import { discoverResources } from './discovery.ts';

const docs = join(import.meta.dirname, '../../apps/docs');
const catalog = readFileSync(join(docs, 'catalog.md'), 'utf8');
const sections = new Map(
  catalog
    .split(/^## /mu)
    .slice(1)
    .map((section) => [section.split('\n')[0], section]),
);
test('domain tables match the registry requirements', () => {
  for (const source of [
    catalog,
    readFileSync(join(docs, 'domains.md'), 'utf8'),
  ]) {
    const lines = source.split('\n');
    const header = lines.findIndex((line) => /^\|\s*Domain\s*\|/u.test(line));
    const body = lines.slice(header + 2);
    const rows = body
      .slice(
        0,
        body.findIndex((line) => !line.startsWith('|')),
      )
      .map((line) =>
        line
          .split('|')
          .slice(1, 3)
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
        requires.join(', ') || 'none',
      ]),
    );
  }
});

test('every domain resource is documented under its owner', () => {
  for (const { owner, name, kind } of discoverResources()) {
    const label = kind === 'prompts' ? `/${name}` : name;
    const section = sections.get(owner) ?? '';
    expect(section, `${owner}/${kind}/${name}`).toMatch(
      new RegExp('`' + RegExp.escape(label) + '(?:`| )', 'u'),
    );
  }
});
