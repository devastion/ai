import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, test } from 'vitest';

import { main } from './cli.ts';

function capture() {
  const out: Array<string> = [];
  const err: Array<string> = [];
  return {
    out: () => out.join(''),
    err: () => err.join(''),
    io: {
      stdout: (text: string) => void out.push(text),
      stderr: (text: string) => void err.push(text),
    },
  };
}

function vault(
  files: Record<string, string>,
  onTestFinished: (fn: () => void) => void,
) {
  const root = mkdtempSync(join(tmpdir(), 'ai-check-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const skill = (name: string, description = 'x') =>
  `---\nname: ${name}\ndescription: ${description}\n---\nBody\n`;

test('--help lists the commands', async () => {
  const run = capture();
  expect(await main(['--help'], run.io)).toBe(0);
  expect(run.out()).toMatch(/Usage: ai <command>/);
  expect(run.out()).toMatch(/^\s+check\s+\S/mu);
});

test('an unknown command fails with usage', async () => {
  const run = capture();
  expect(await main(['nope'], run.io)).toBe(1);
  expect(run.err()).toMatch(/Unknown command: nope[\s\S]*check/);
});

test('check passes on the repository tree', async () => {
  const run = capture();
  expect(await main(['check'], run.io)).toBe(0);
  expect(run.err()).toBe('');
});

test('check reports broken frontmatter as file:line', async ({
  onTestFinished,
}) => {
  const root = vault(
    {
      'domains/a/skills/good/SKILL.md': skill('good'),
      'domains/a/skills/bad/SKILL.md': '---\nname: bad\ndescription: ""\n---\n',
      'domains/a/prompts/dup.md': '---\ndescription: x\ndescription: y\n---\n',
      '.pi/skills/local/SKILL.md': '---\nname: local\n---\n',
    },
    onTestFinished,
  );
  const run = capture();
  expect(
    await main(['check'], run.io, {
      root,
      domains: [{ name: 'a', requires: [] }],
    }),
  ).toBe(1);
  expect(run.err().split('\n').filter(Boolean).toSorted()).toEqual([
    '.pi/skills/local/SKILL.md:1: Expected a nonblank string for description',
    'domains/a/prompts/dup.md:3: Map keys must be unique',
    'domains/a/skills/bad/SKILL.md:3: Expected a nonblank string for description',
  ]);
});

test('check reports resource validation failures', async ({
  onTestFinished,
}) => {
  const root = vault(
    { 'domains/a/skills/demo/SKILL.md': skill('other') },
    onTestFinished,
  );
  const run = capture();
  expect(
    await main(['check'], run.io, {
      root,
      domains: [{ name: 'a', requires: [] }],
    }),
  ).toBe(1);
  expect(run.err()).toMatch(/Expected name demo/);
});

test('check reports a domain that requires an unknown domain', async ({
  onTestFinished,
}) => {
  const root = vault(
    { 'domains/a/prompts/p.md': '---\ndescription: x\n---\n' },
    onTestFinished,
  );
  const run = capture();
  expect(
    await main(['check'], run.io, {
      root,
      domains: [{ name: 'a', requires: ['ghost'] }],
    }),
  ).toBe(1);
  expect(run.err()).toMatch(/Domain a requires ghost/);
});

test('eval --help lists the evaluation subcommands', async () => {
  const run = capture();
  expect(await main(['eval', '--help'], run.io)).toBe(0);
  for (const name of [
    'run',
    'triggers',
    'improve',
    'report',
    'compare',
    'matrix',
  ]) {
    expect(run.out()).toMatch(new RegExp(`^\\s+${name}\\s`, 'mu'));
  }
});

test('eval rejects a saved run path with exit code 1', async () => {
  const run = capture();
  expect(await main(['eval', 'report', '../outside'], run.io)).toBe(1);
  expect(run.err()).toBe('report requires a valid saved run ID\n');
});
