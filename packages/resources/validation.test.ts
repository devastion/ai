import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { discoverResources } from './discovery.ts';
import { checkedResources } from './validation.ts';

const domains = [{ name: 'a', requires: [] }];

function vault(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'validation-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, 'domains', 'a', path, '..'), { recursive: true });
    writeFileSync(join(root, 'domains', 'a', path), text);
  }
  return root;
}

function check(root: string) {
  return checkedResources(
    discoverResources(root, { domains, enabledDomains: ['a'] }),
    domains,
  );
}

test('a skill whose frontmatter name differs from its folder is refused', ({
  onTestFinished,
}) => {
  const root = vault({
    'skills/demo/SKILL.md': '---\nname: other\ndescription: x\n---\nBody\n',
  });
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  expect(() => check(root)).toThrow(/Expected name demo/);
});

test('an agent naming a missing skill is refused', ({ onTestFinished }) => {
  const root = vault({
    'skills/demo/SKILL.md': '---\nname: demo\ndescription: x\n---\nBody\n',
    'agents/helper.md':
      '---\nname: helper\ndescription: x\nskills: demo, gone\n---\nBody\n',
  });
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  expect(() => check(root)).toThrow(/Missing skills\/ ?gone/);
});

test('an agent listing present skills passes', ({ onTestFinished }) => {
  const root = vault({
    'skills/demo/SKILL.md': '---\nname: demo\ndescription: x\n---\nBody\n',
    'agents/helper.md':
      '---\nname: helper\ndescription: x\nskills: [demo]\n---\nBody\n',
  });
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  expect(check(root).map(({ name }) => name)).toEqual(['demo', 'helper']);
});
