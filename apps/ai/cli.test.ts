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

const requiredRoleFields = ['tools: [read]', 'skills: []', 'effort: low'];

// Appends each required Role field the frontmatter leaves out, after it, so
// a test can focus on one field and keep its line numbers.
const role = (frontmatter: string, { complete = true } = {}) => {
  const missing = complete
    ? requiredRoleFields.filter(
        (field) =>
          !new RegExp(`^${field.split(':')[0]}:`, 'mu').test(frontmatter),
      )
    : [];
  return `---\nname: r\ndescription: x\n${[frontmatter, ...missing].join('\n')}\n---\nPrompt\n`;
};

async function checkRole(
  frontmatter: string,
  onTestFinished: (fn: () => void) => void,
  options: { complete?: boolean } = {},
) {
  const root = vault(
    { 'domains/a/agents/r.md': role(frontmatter, options) },
    onTestFinished,
  );
  const run = capture();
  const code = await main(['check'], run.io, {
    root,
    domains: [{ name: 'a', requires: [] }],
  });
  return { code, err: run.err() };
}

test.for<[string, string]>([
  [
    'thinking: high',
    'domains/a/agents/r.md:4: thinking is not a Role field; use effort',
  ],
  [
    'systemPromptMode: replace',
    'domains/a/agents/r.md:4: systemPromptMode is not a Role field; the body is the full system prompt',
  ],
  [
    'model: opus',
    'domains/a/agents/r.md:4: model is not a Role field; each machine and Harness chooses the model',
  ],
])(
  'check rejects the Role field in %s',
  async ([field, expected], { onTestFinished }) => {
    expect(await checkRole(field, onTestFinished)).toEqual({
      code: 1,
      err: `${expected}\n`,
    });
  },
);

test.for<[string, string]>([
  [
    'tools: read, grep',
    'domains/a/agents/r.md:4: tools must be a YAML list of names, not a comma-separated string',
  ],
  [
    'skills: a, b',
    'domains/a/agents/r.md:4: skills must be a YAML list of names, not a comma-separated string',
  ],
])(
  'check rejects a comma string in %s',
  async ([field, expected], { onTestFinished }) => {
    expect(await checkRole(field, onTestFinished)).toEqual({
      code: 1,
      err: `${expected}\n`,
    });
  },
);

test.for<[string, string]>([
  [
    'tools: [read, lsp_hover]',
    "domains/a/agents/r.md:4: Unknown tool lsp_hover; use the Agent's tool names",
  ],
  [
    'tools: [read, code]',
    "domains/a/agents/r.md:4: Unknown tool code; use the Agent's tool names",
  ],
  [
    'tools: [structural_search]',
    "domains/a/agents/r.md:4: Unknown tool structural_search; use the Agent's tool names",
  ],
  [
    'tools: [subagent]',
    "domains/a/agents/r.md:4: Unknown tool subagent; use the Agent's tool names",
  ],
  [
    'effort: max',
    'domains/a/agents/r.md:4: effort must be low, medium or high',
  ],
  ['color: red', 'domains/a/agents/r.md:4: color is not a Role field'],
])('check rejects %s', async ([field, expected], { onTestFinished }) => {
  expect(await checkRole(field, onTestFinished)).toEqual({
    code: 1,
    err: `${expected}\n`,
  });
});

test('check accepts a canonical Role', async ({ onTestFinished }) => {
  expect(
    await checkRole(
      'tools:\n  - read\n  - bash\n  - web_fetch\n  - context_get\nskills: []\neffort: low',
      onTestFinished,
    ),
  ).toEqual({ code: 0, err: '' });
});

test.for<[string, string]>([
  [
    'tools: [read]\nskills: []',
    'domains/a/agents/r.md:1: effort is required; use low, medium or high',
  ],
  [
    'skills: []\neffort: low',
    'domains/a/agents/r.md:1: tools is required as a YAML list of names',
  ],
  [
    'tools: [read]\neffort: low',
    'domains/a/agents/r.md:1: skills is required as a YAML list of names',
  ],
])(
  'check requires every Role field: %s',
  async ([frontmatter, expected], { onTestFinished }) => {
    expect(
      await checkRole(frontmatter, onTestFinished, { complete: false }),
    ).toEqual({
      code: 1,
      err: `${expected}\n`,
    });
  },
);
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
