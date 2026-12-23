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
  const root = mkdtempSync(join(tmpdir(), 'ai-codex-'));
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

const domains = [
  { name: 'a', requires: ['b'] },
  { name: 'b', requires: [] },
];

function run(root: string, argv: Array<string>) {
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

const role = (frontmatter: Array<string>, body: string) =>
  ['---', ...frontmatter, '---', '', body].join('\n');

const reader = role(
  [
    'name: reader',
    "description: 'Read a: b'",
    'tools:',
    '  - read',
    '  - grep',
    '  - github',
    'skills:',
    '  - alpha',
    'effort: high',
  ],
  '# Reader\n\nRead the "code" in C:\\src.\n',
);
const writer = role(
  [
    'name: writer',
    'description: Write',
    'tools:',
    '  - read',
    '  - edit',
    'skills: []',
    'effort: medium',
  ],
  "# Writer\n\nKeep ''' as is.\n",
);
const scanner = role(
  [
    'name: scanner',
    'description: Scan',
    'tools: [read, grep]',
    'skills: []',
    'effort: low',
  ],
  'Scan.\n',
);
const files = {
  'domains/a/skills/alpha/SKILL.md': '---\nname: alpha\ndescription: x\n---\n',
  'domains/a/agents/reader.md': reader,
  'domains/b/agents/writer.md': writer,
  'domains/b/agents/scanner.md': scanner,
  'domains/b/prompts/ask.md':
    "---\ndescription: x\nargument-hint: '<topic>'\n---\nAsk about $@.\n",
};

test('build writes Codex agents and prompts for every Domain', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  expect((await run(root, ['build', 'b'])).code).toBe(0);
  const codex = join(root, 'dist/codex');
  expect(tree(codex)).toEqual([
    'agents/reader.toml',
    'agents/scanner.toml',
    'agents/writer.toml',
    'prompts/ask.md',
  ]);
  expect(readFileSync(join(codex, 'agents/reader.toml'), 'utf8')).toBe(
    [
      'name = "reader"',
      'description = "Read a: b"',
      'model_reasoning_effort = "high"',
      "developer_instructions = '''",
      '# Reader',
      '',
      String.raw`Read the "code" in C:\src.`,
      "'''",
      '',
    ].join('\n'),
  );
  expect(readFileSync(join(codex, 'agents/writer.toml'), 'utf8')).toBe(
    [
      'name = "writer"',
      'description = "Write"',
      'model_reasoning_effort = "medium"',
      `developer_instructions = "# Writer\\n\\nKeep ''' as is.\\n"`,
      '',
    ].join('\n'),
  );
  expect(readFileSync(join(codex, 'agents/scanner.toml'), 'utf8')).toBe(
    [
      'name = "scanner"',
      'description = "Scan"',
      'model_reasoning_effort = "low"',
      'sandbox_mode = "read-only"',
      "developer_instructions = '''",
      'Scan.',
      "'''",
      '',
    ].join('\n'),
  );
  expect(readFileSync(join(codex, 'prompts/ask.md'), 'utf8')).toBe(
    "---\ndescription: x\nargument-hint: '<topic>'\n---\nAsk about $ARGUMENTS.\n",
  );
});

test('check lists every gap by Harness and resource and exits 0', async ({
  onTestFinished,
}) => {
  const root = vault(files, onTestFinished);
  expect(await run(root, ['check'])).toEqual({
    code: 0,
    stderr: '',
    stdout: [
      'Gaps (skipped or reduced; not errors):',
      'Claude',
      '  role a:reader: drops tools with no Claude name: github',
      'Codex',
      "  role a:reader: no tool allowlist (read, grep, github); not read-only, since Codex's read-only sandbox blocks the network tools (github)",
      '  role a:reader: no skills list (alpha)',
      '  prompt b:ask: deprecated ~/.codex/prompts location, run as /prompts:ask',
      '  role b:scanner: no tool allowlist (read, grep); runs read-only',
      '  role b:writer: no tool allowlist (read, edit); every tool is available',
      '',
    ].join('\n'),
  });
});

test('check prints no gap report when nothing is lost', async ({
  onTestFinished,
}) => {
  const root = vault(
    {
      'domains/a/skills/alpha/SKILL.md':
        files['domains/a/skills/alpha/SKILL.md'],
      'domains/b/agents/editor.md': role(
        [
          'name: editor',
          'description: x',
          'tools: []',
          'skills: []',
          'effort: low',
        ],
        'Body\n',
      ),
    },
    onTestFinished,
  );
  expect(await run(root, ['check'])).toEqual({
    code: 0,
    stderr: '',
    stdout: '',
  });
});

test('check still fails on validation errors alongside gaps', async ({
  onTestFinished,
}) => {
  const root = vault(
    {
      ...files,
      'domains/b/agents/broken.md': role(
        [
          'name: broken',
          'description: x',
          'tools: []',
          'skills: []',
          'effort: max',
        ],
        'Body\n',
      ),
    },
    onTestFinished,
  );
  const result = await run(root, ['check']);
  expect(result.code).toBe(1);
  expect(result.stderr).toBe(
    'domains/b/agents/broken.md:6: effort must be low, medium or high\n',
  );
});

test('build leaves a missing Role field out of the Codex agent', async ({
  onTestFinished,
}) => {
  const root = vault(
    {
      'domains/a/.gitkeep': '',
      'domains/b/agents/bare.md': role(['name: bare'], 'Body\n'),
    },
    onTestFinished,
  );
  expect(await run(root, ['build'])).toMatchObject({ code: 0, stderr: '' });
  expect(readFileSync(join(root, 'dist/codex/agents/bare.toml'), 'utf8')).toBe(
    ['name = "bare"', "developer_instructions = '''", 'Body', "'''", ''].join(
      '\n',
    ),
  );
});
