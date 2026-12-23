import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { discoverResources } from './discovery.ts';

const domains = [
  { name: 'a', requires: ['b'] },
  { name: 'b', requires: [] },
];

test('validates every requires before scanning', () => {
  const root = 'unused';
  expect(() =>
    discoverResources(root, [{ name: 'a', requires: ['missing'] }]),
  ).toThrow(/Domain a requires missing/);
  expect(() =>
    discoverResources(root, [
      { name: 'a', requires: ['b'] },
      { name: 'b', requires: ['a'] },
    ]),
  ).toThrow(/a -> b -> a/);
  expect(() =>
    discoverResources(root, [
      { name: 'a', requires: [] },
      { name: 'a', requires: [] },
    ]),
  ).toThrow(/Duplicate domain/);
});

test('every registered domain contributes its resources', ({
  onTestFinished,
}) => {
  const root = mkdtempSync(join(tmpdir(), 'resources-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const { name } of domains) {
    const dir = join(root, 'domains', name, 'prompts');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name + '.md'), 'sample');
  }
  expect(
    discoverResources(root, domains).map(({ owner, name }) => [owner, name]),
  ).toEqual([
    ['a', 'a'],
    ['b', 'b'],
  ]);
});

test('extension folders are not resources', ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'resources-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'domains', 'b', 'extensions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'tool.ts'), 'export {};');
  expect(discoverResources(root, [domains[1]!])).toEqual([]);
});
