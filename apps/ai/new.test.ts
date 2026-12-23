import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test } from 'vitest';

import type { DomainDefinition } from '../../domains/registry.ts';
import { main } from './cli.ts';

function capture() {
  const err: Array<string> = [];
  return {
    err: () => err.join(''),
    io: { stdout: () => {}, stderr: (text: string) => void err.push(text) },
  };
}

function vault(
  files: Record<string, string>,
  onTestFinished: (fn: () => void) => void,
) {
  const root = mkdtempSync(join(tmpdir(), 'ai-new-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const domains = [{ name: 'a', requires: [] }];
const files = { 'domains/a/prompts/p.md': '---\ndescription: x\n---\n' };

async function passesCheck(
  root: string,
  definitions: ReadonlyArray<DomainDefinition> = domains,
) {
  const run = capture();
  const code = await main(['check'], run.io, {
    root,
    domains: definitions,
  });
  return { code, err: run.err() };
}

test.for<[string, string]>([
  ['skill', 'domains/a/skills/demo/SKILL.md'],
  ['prompt', 'domains/a/prompts/demo.md'],
  ['role', 'domains/a/agents/demo.md'],
])(
  'new %s scaffolds a resource that passes check',
  async ([kind, path], { onTestFinished }) => {
    const root = vault(files, onTestFinished);
    const run = capture();
    expect(
      await main(['new', kind, 'demo', '--domain', 'a'], run.io, {
        root,
        domains,
      }),
    ).toBe(0);
    expect(run.err()).toBe('');
    expect(existsSync(join(root, path))).toBe(true);
    expect(await passesCheck(root)).toEqual({ code: 0, err: '' });
  },
);

test('new skill includes empty evals and triggers', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  await main(['new', 'skill', 'demo', '--domain', 'a'], capture().io, {
    root,
    domains,
  });
  const evals = join(root, 'domains/a/skills/demo/evals');
  expect(JSON.parse(readFileSync(join(evals, 'evals.json'), 'utf8'))).toEqual({
    skill_name: 'demo',
    evals: [],
  });
  expect(
    JSON.parse(readFileSync(join(evals, 'triggers.json'), 'utf8')),
  ).toEqual([]);
});

const registry = `export interface DomainDefinition {
  name: string;
  requires: ReadonlyArray<string>;
}

export const domains = [
  { name: 'a', requires: [] },
  { name: 'c', requires: [] },
] as const satisfies ReadonlyArray<DomainDefinition>;
`;

test('new domain registers the Domain and passes check', async ({
  onTestFinished,
}) => {
  const root = vault(
    {
      'domains/registry.ts': registry,
      'domains/a/prompts/p.md': '---\ndescription: x\n---\n',
      'domains/c/prompts/q.md': '---\ndescription: x\n---\n',
    },
    onTestFinished,
  );
  const before = [
    { name: 'a', requires: [] },
    { name: 'c', requires: [] },
  ];
  const run = capture();
  expect(
    await main(['new', 'domain', 'b'], run.io, { root, domains: before }),
  ).toBe(0);
  expect(run.err()).toBe('');
  const module: { domains: ReadonlyArray<DomainDefinition> } = await import(
    pathToFileURL(join(root, 'domains/registry.ts')).href
  );
  expect(module.domains.map(({ name }) => name)).toEqual(['a', 'b', 'c']);
  expect(await passesCheck(root, module.domains)).toEqual({ code: 0, err: '' });
});

test.for<[Array<string>, string]>([
  [['skill', 'p', '--domain', 'a'], 'domains/a/skills/p/SKILL.md'],
  [['prompt', 'p', '--domain', 'a'], 'domains/a/prompts/p.md'],
  [['domain', 'a'], 'domains/a'],
])(
  'new %j refuses to overwrite an existing resource',
  async ([args], { onTestFinished }) => {
    // A skill named p would clash with nothing on disk, so seed one.
    const root = vault(
      {
        ...files,
        'domains/a/skills/p/SKILL.md': '---\nname: p\ndescription: x\n---\n',
      },
      onTestFinished,
    );
    const prompt = join(root, 'domains/a/prompts/p.md');
    const run = capture();
    expect(await main(['new', ...args], run.io, { root, domains })).toBe(1);
    expect(run.err()).toMatch(/already exists/);
    expect(readFileSync(prompt, 'utf8')).toBe(files['domains/a/prompts/p.md']);
  },
);

test('new refuses a name that exists in another Domain', async ({
  onTestFinished,
}) => {
  const root = vault(
    { ...files, 'domains/b/prompts/demo.md': '---\ndescription: x\n---\n' },
    onTestFinished,
  );
  const run = capture();
  const definitions = [...domains, { name: 'b', requires: [] }];
  expect(
    await main(['new', 'prompt', 'demo', '--domain', 'a'], run.io, {
      root,
      domains: definitions,
    }),
  ).toBe(1);
  expect(run.err()).toMatch(/prompts\/demo already exists in b/);
  expect(existsSync(join(root, 'domains/a/prompts/demo.md'))).toBe(false);
});

test.for<[Array<string>, RegExp]>([
  [['widget', 'x'], /Usage: ai new/],
  [['skill', 'x'], /--domain/],
  [['skill', 'x', '--domain', 'ghost'], /Unknown domain: ghost/],
  [['skill', 'Bad Name', '--domain', 'a'], /Invalid name/],
])(
  'new %j fails with a message',
  async ([args, message], { onTestFinished }) => {
    const root = vault(files, onTestFinished);
    const run = capture();
    expect(await main(['new', ...args], run.io, { root, domains })).toBe(1);
    expect(run.err()).toMatch(message);
  },
);
