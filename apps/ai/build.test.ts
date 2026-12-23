import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, test } from 'vitest';

import { main } from './cli.ts';

const io = { stdout: () => {}, stderr: () => {} };

function vault(
  files: Record<string, string>,
  onTestFinished: (fn: () => void) => void,
) {
  const root = mkdtempSync(join(tmpdir(), 'ai-build-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const files = {
  'domains/a/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: x\n---\n',
  'domains/a/skills/alpha/references/notes.md': 'Notes\n',
  'domains/a/skills/alpha/evals/evals.json': '[]\n',
  'domains/a/prompts/ask.md': '---\ndescription: x\n---\nAsk\n',
  'domains/a/agents/helper.md': '---\nname: helper\ndescription: x\n---\nHi\n',
  'domains/b/skills/beta/SKILL.md': '---\nname: beta\ndescription: x\n---\n',
  'domains/c/prompts/see.md': '---\ndescription: x\n---\nSee\n',
  'domains/d/prompts/dee.md': '---\ndescription: x\n---\nDee\n',
};
const domains = [
  { name: 'a', requires: ['b'] },
  { name: 'b', requires: ['c'] },
  { name: 'c', requires: [] },
  { name: 'd', requires: [] },
];

function tree(dir: string): Array<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .toSorted();
}

test('build writes every Domain into one pi package', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  expect(await main(['build'], io, { root, domains })).toBe(0);
  const pi = join(root, 'dist/pi');
  expect(tree(pi)).toEqual([
    'agents/helper.md',
    'package.json',
    'prompts/ask.md',
    'prompts/dee.md',
    'prompts/see.md',
    'skills/alpha/SKILL.md',
    'skills/alpha/references/notes.md',
    'skills/beta/SKILL.md',
  ]);
  expect(readFileSync(join(pi, 'agents/helper.md'), 'utf8')).toBe(
    files['domains/a/agents/helper.md'],
  );
  expect(JSON.parse(readFileSync(join(pi, 'package.json'), 'utf8'))).toEqual({
    name: '@devastion/ai-pi',
    private: true,
    keywords: ['pi-package'],
    pi: { skills: ['./skills'], prompts: ['./prompts'] },
  });
});

test('build with Domains adds their requires transitively', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  expect(await main(['build', 'a'], io, { root, domains })).toBe(0);
  expect(tree(join(root, 'dist/pi'))).toEqual([
    'agents/helper.md',
    'package.json',
    'prompts/ask.md',
    'prompts/see.md',
    'skills/alpha/SKILL.md',
    'skills/alpha/references/notes.md',
    'skills/beta/SKILL.md',
  ]);
});

test('build rejects an unknown Domain', async ({ onTestFinished }) => {
  const root = vault(files, onTestFinished);
  const err: Array<string> = [];
  const run = { ...io, stderr: (text: string) => void err.push(text) };
  expect(await main(['build', 'nope'], run, { root, domains })).toBe(1);
  expect(err.join('')).toBe('Unknown domain: nope\n');
  expect(existsSync(join(root, 'dist'))).toBe(false);
});
