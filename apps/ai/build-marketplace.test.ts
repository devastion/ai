import {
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

function vault(
  files: Record<string, string>,
  onTestFinished: (fn: () => void) => void,
) {
  const root = mkdtempSync(join(tmpdir(), 'ai-marketplace-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function tree(dir: string): Array<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .toSorted();
}

const author = { name: 'Dimitar Banev', url: 'https://github.com/devastion' };
const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const files = {
  'domains/a/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: x\n---\n',
  'domains/a/skills/alpha/evals/evals.json': '[]\n',
  'domains/b/skills/beta/SKILL.md': '---\nname: beta\ndescription: x\n---\n',
  'domains/b/skills/beta/scripts/run.sh': 'echo\n',
};
const domains = [
  { name: 'a', requires: ['b'] },
  { name: 'b', requires: [] },
];

function run(root: string, argv: Array<string> = ['build']) {
  const out: Array<string> = [];
  const err: Array<string> = [];
  const io = {
    stdout: (text: string) => void out.push(text),
    stderr: (text: string) => void err.push(text),
  };
  return main(argv, io, { root, domains }).then((code) => ({
    code,
    stdout: out.join(''),
    stderr: err.join(''),
  }));
}

test('build writes a marketplace with one plugin per Domain', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  expect((await run(root)).code).toBe(0);
  const market = join(root, 'dist/marketplace');
  expect(tree(market)).toEqual([
    '.claude-plugin/marketplace.json',
    'plugins/a/.claude-plugin/plugin.json',
    'plugins/a/.codex-plugin/plugin.json',
    'plugins/a/skills/alpha/SKILL.md',
    'plugins/b/.claude-plugin/plugin.json',
    'plugins/b/.codex-plugin/plugin.json',
    'plugins/b/skills/beta/SKILL.md',
    'plugins/b/skills/beta/scripts/run.sh',
  ]);
  expect(json(join(market, '.claude-plugin/marketplace.json'))).toEqual({
    name: 'devastion-ai',
    owner: { name: 'Dimitar Banev' },
    description:
      "Dimitar's personal skills, commands and Roles, one plugin per Domain",
    plugins: [
      { name: 'a', source: './plugins/a', description: 'The a Domain' },
      { name: 'b', source: './plugins/b', description: 'The b Domain' },
    ],
  });
  expect(json(join(market, 'plugins/a/.claude-plugin/plugin.json'))).toEqual({
    name: 'a',
    description: 'The a Domain',
    author,
    license: 'MIT',
    dependencies: ['b'],
  });
  expect(json(join(market, 'plugins/b/.claude-plugin/plugin.json'))).toEqual({
    name: 'b',
    description: 'The b Domain',
    author,
    license: 'MIT',
  });
  expect(json(join(market, 'plugins/a/.codex-plugin/plugin.json'))).toEqual({
    name: 'a',
    description: 'The a Domain',
    author,
    license: 'MIT',
    skills: './skills/',
  });
});

test('build turns prompts into Claude commands that take $ARGUMENTS', async ({
  onTestFinished,
}) => {
  const prompt =
    "---\ndescription: x\nargument-hint: '<topic>'\n---\nAsk about $@.\n\nAgain: $@\n";
  const root = vault(
    { ...files, 'domains/a/prompts/ask.md': prompt },
    onTestFinished,
  );
  expect((await run(root)).code).toBe(0);
  expect(
    readFileSync(
      join(root, 'dist/marketplace/plugins/a/commands/ask.md'),
      'utf8',
    ),
  ).toBe(
    "---\ndescription: x\nargument-hint: '<topic>'\n---\nAsk about $ARGUMENTS.\n\nAgain: $ARGUMENTS\n",
  );
});

test('build turns Roles into Claude agents and reports dropped tools', async ({
  onTestFinished,
}) => {
  const role = [
    '---',
    'name: helper',
    "description: 'Help with a: b'",
    'tools:',
    '  - read',
    '  - grep',
    '  - find',
    '  - ls',
    '  - bash',
    '  - web_fetch',
    '  - code',
    '  - github',
    'skills:',
    '  - alpha',
    '  - beta',
    'effort: high',
    '---',
    '',
    '# Helper',
    '',
    'Help.',
    '',
  ].join('\n');
  const root = vault(
    { ...files, 'domains/a/agents/helper.md': role },
    onTestFinished,
  );
  const result = await run(root);
  expect(result.code).toBe(0);
  expect(
    readFileSync(
      join(root, 'dist/marketplace/plugins/a/agents/helper.md'),
      'utf8',
    ),
  ).toBe(
    [
      '---',
      'name: helper',
      "description: 'Help with a: b'",
      'tools: Read, Grep, Glob, Bash, WebFetch',
      'skills:',
      '  - a:alpha',
      '  - b:beta',
      'effort: high',
      '---',
      '',
      '# Helper',
      '',
      'Help.',
      '',
    ].join('\n'),
  );
  expect(result.stderr).toBe(
    'Claude: Role a:helper drops tools with no Claude name: code, github\n',
  );
});
