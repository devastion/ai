import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { discoverResources } from './discovery.ts';

const domains = [
  { name: 'a', requires: ['b'] },
  { name: 'b', requires: [] },
];

test('validates the whole graph, including disabled cycles, before scanning', () => {
  const root = 'unused';
  expect(() =>
    discoverResources(root, { domains, enabledDomains: ['unknown'] }),
  ).toThrow(/Unknown enabled/);
  expect(() =>
    discoverResources(root, { domains, enabledDomains: ['b', 'b'] }),
  ).toThrow(/Duplicate enabled/);
  expect(() =>
    discoverResources(root, { domains, enabledDomains: ['a'] }),
  ).toThrow(/requires b/);
  expect(() =>
    discoverResources(root, {
      domains: [
        { name: 'a', requires: ['b'] },
        { name: 'b', requires: ['a'] },
      ],
      enabledDomains: [],
    }),
  ).toThrow(/a -> b -> a/);
});

test('an isolated registry controls resources without the Pi app', ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), 'resources-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const { name } of domains) {
    const dir = join(root, 'domains', name, 'prompts');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name + '.md'), 'sample');
  }
  const resources = discoverResources(root, { domains, enabledDomains: ['b'] });
  expect(resources.map(({ name, enabled }) => [name, enabled])).toEqual([
    ['a', false],
    ['b', true],
  ]);
});

test('extension folders are not resources', ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'resources-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'domains', 'b', 'extensions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tool.ts'), 'export {};');
  expect(
    discoverResources(root, { domains: [domains[1]!], enabledDomains: ['b'] }),
  ).toEqual([]);
});
