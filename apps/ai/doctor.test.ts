import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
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

function write(path: string, text = 'x\n', mtime?: Date) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mtime) {
    utimesSync(path, mtime, mtime);
  }
}

function link(target: string, path: string) {
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path);
}

const old = new Date('2026-01-01T00:00:00Z');
const recent = new Date('2026-06-01T00:00:00Z');

/**
 * A fixture machine: an ai checkout, a fake Nix store and a home directory
 * laid out the way Home Manager leaves the MacBook (links into a store
 * generation that point on to the store or, in live mode, to the checkout).
 */
function machine(onTestFinished: (fn: () => void) => void) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ai-doctor-')));
  onTestFinished(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'github/ai');
  const home = join(base, 'home');
  const store = join(base, 'nix/store');
  write(join(root, 'domains/a/skills/s/SKILL.md'), 'x\n', old);
  write(join(root, 'instructions/AGENTS.md'));
  write(join(root, 'instructions/APPEND_SYSTEM.md'));
  for (const target of ['pi', 'marketplace', 'codex']) {
    write(join(root, 'dist', target, 'file'), 'x\n', recent);
  }
  const files = join(store, 'hm-files');
  const agentDir = join(home, '.config/agent');
  const deliver = (relative: string, source: string) => {
    link(source, join(files, relative));
    link(join(files, relative), join(agentDir, relative));
  };
  return {
    root,
    home,
    context: { root, domains: [{ name: 'a', requires: [] }], home, env: {} },
    pinned: () => {
      const pi = join(store, 'ai-pi');
      write(join(pi, 'package.json'), '{}');
      write(join(store, 'AGENTS.md'));
      write(join(store, 'APPEND_SYSTEM.md'));
      deliver('packages/ai-pi', pi);
      deliver('AGENTS.md', join(store, 'AGENTS.md'));
      deliver('APPEND_SYSTEM.md', join(store, 'APPEND_SYSTEM.md'));
    },
    live: () => {
      deliver('packages/ai-pi', join(root, 'dist/pi'));
      deliver('AGENTS.md', join(root, 'instructions/AGENTS.md'));
      deliver('APPEND_SYSTEM.md', join(root, 'instructions/APPEND_SYSTEM.md'));
    },
    deliver,
    agentDir,
  };
}

test('doctor reports an Agent that reads the live checkout', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  fixture.live();
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toMatch(/^Agent: live\n/mu);
  expect(run.out()).toMatch(/^ {2}packages\/ai-pi: live\n/mu);
  expect(run.out()).toMatch(/^ {2}AGENTS\.md: live\n/mu);
});

test('doctor reports an Agent that reads the pinned build', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  fixture.pinned();
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toMatch(/^Agent: pinned\n/mu);
  expect(run.out()).toMatch(/^ {2}APPEND_SYSTEM\.md: pinned\n/mu);
});

test('doctor fails on a broken link and names it', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  fixture.live();
  rmSync(join(fixture.root, 'dist/pi'), { recursive: true });
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(1);
  expect(run.out()).toMatch(/^Agent: broken\n/mu);
  expect(run.out()).toContain(
    `  packages/ai-pi: broken (${join(fixture.agentDir, 'packages/ai-pi')})\n`,
  );
});

test('doctor reports a Harness with nothing installed without failing', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toMatch(/^Agent: not installed\n/mu);
});

test('doctor finds the Agent under XDG_CONFIG_HOME', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const config = join(fixture.home, 'xdg');
  link(join(fixture.root, 'dist/pi'), join(config, 'agent/packages/ai-pi'));
  const run = capture();
  const context = { ...fixture.context, env: { XDG_CONFIG_HOME: config } };
  expect(await main(['doctor'], run.io, context)).toBe(0);
  expect(run.out()).toMatch(/^ {2}packages\/ai-pi: live\n/mu);
});

test('doctor reports an up-to-date dist/', async ({ onTestFinished }) => {
  const fixture = machine(onTestFinished);
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain('dist/: up to date\n');
});

test('doctor flags a dist/ older than the Domains without failing', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  write(join(fixture.root, 'domains/a/prompts/p.md'), 'x\n', new Date());
  rmSync(join(fixture.root, 'dist/codex'), { recursive: true });
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain(
    'dist/: stale (pi, marketplace; missing: codex); run ai build\n',
  );
});

test('doctor reports a Harness that reads both sources as mixed', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  fixture.deliver('packages/ai-pi', join(fixture.root, 'dist/pi'));
  write(join(fixture.home, 'AGENTS.md'));
  fixture.deliver('AGENTS.md', join(fixture.home, 'AGENTS.md'));
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toMatch(/^Agent: mixed\n/mu);
  expect(run.out()).toMatch(/^ {2}APPEND_SYSTEM\.md: missing\n/mu);
});

test('doctor flags a dist/ older than the build code', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  write(join(fixture.root, 'apps/ai/build.ts'), 'x\n', new Date());
  write(join(fixture.root, 'apps/ai/build.test.ts'), 'x\n', old);
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain(
    'dist/: stale (pi, marketplace, codex); run ai build\n',
  );
});

test('doctor ignores build code tests when checking dist/', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  write(join(fixture.root, 'apps/ai/build.test.ts'), 'x\n', new Date());
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain('dist/: up to date\n');
});

/** Claude Code settings as Home Manager writes them for the ai marketplace. */
function claudeSettings(marketplace: string) {
  return JSON.stringify({
    extraKnownMarketplaces: {
      'devastion-ai': { source: { source: 'directory', path: marketplace } },
    },
    enabledPlugins: {
      'a@devastion-ai': true,
      'b@devastion-ai': false,
      'other@elsewhere': true,
    },
  });
}

test('doctor reports a Claude marketplace that reads the pinned build', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const store = join(fixture.home, '../nix/store/ai-marketplace');
  write(join(store, 'file'));
  write(join(fixture.home, '.claude/settings.json'), claudeSettings(store));
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain(
    'Claude: pinned\n  marketplace: pinned\n  plugins: a\n',
  );
});

test('doctor finds Claude under CLAUDE_CONFIG_DIR and reports it live', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const config = join(fixture.home, '.config/claude');
  write(
    join(config, 'settings.json'),
    claudeSettings(join(fixture.root, 'dist/marketplace')),
  );
  const run = capture();
  const context = { ...fixture.context, env: { CLAUDE_CONFIG_DIR: config } };
  expect(await main(['doctor'], run.io, context)).toBe(0);
  expect(run.out()).toContain('Claude: live\n  marketplace: live\n');
});

test('doctor fails on a Claude marketplace that does not exist', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const gone = join(fixture.root, 'dist/gone');
  write(join(fixture.home, '.claude/settings.json'), claudeSettings(gone));
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(1);
  expect(run.out()).toContain(
    `Claude: broken\n  marketplace: broken (${gone})\n`,
  );
});

test('doctor reports Claude and Codex with nothing installed', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain(
    'Claude: not installed\n  marketplace: missing\n  plugins: none enabled\n',
  );
  expect(run.out()).toContain(
    [
      'Codex: not installed',
      '  marketplace: missing',
      '  agents: missing',
      '  prompts: missing',
      '  plugins: none enabled',
      '',
    ].join('\n'),
  );
});

/** A Codex config.toml as Home Manager writes it for the ai marketplace. */
function codexConfig(marketplace: string) {
  return [
    '[features]',
    'plugins = true',
    '[marketplaces.devastion-ai]',
    'source_type = "local"',
    `source = ${JSON.stringify(marketplace)}`,
    '[plugins."a@devastion-ai"]',
    'enabled = true',
    '[plugins."b@devastion-ai"]',
    'enabled = true',
    '[plugins."c@devastion-ai"]',
    'enabled = false',
    '',
  ].join('\n');
}

test('doctor reports Codex reading the pinned build', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const store = join(fixture.home, '../nix/store');
  const codexHome = join(fixture.home, '.codex');
  write(join(store, 'ai-marketplace/file'));
  write(join(store, 'ai-codex/agents/r.toml'));
  write(join(store, 'ai-codex/prompts/p.md'));
  write(
    join(codexHome, 'config.toml'),
    codexConfig(join(store, 'ai-marketplace')),
  );
  link(join(store, 'ai-codex/agents'), join(codexHome, 'agents'));
  link(join(store, 'ai-codex/prompts'), join(codexHome, 'prompts'));
  const run = capture();
  expect(await main(['doctor'], run.io, fixture.context)).toBe(0);
  expect(run.out()).toContain(
    [
      'Codex: pinned',
      '  marketplace: pinned',
      '  agents: pinned',
      '  prompts: pinned',
      '  plugins: a, b',
      '',
    ].join('\n'),
  );
});

test('doctor finds Codex under CODEX_HOME and names a broken link', async ({
  onTestFinished,
}) => {
  const fixture = machine(onTestFinished);
  const codexHome = join(fixture.home, '.config/codex');
  write(join(fixture.root, 'dist/codex/agents/r.toml'));
  write(join(fixture.root, 'dist/codex/prompts/p.md'));
  write(
    join(codexHome, 'config.toml'),
    codexConfig(join(fixture.root, 'dist/marketplace')),
  );
  link(join(fixture.root, 'dist/codex/agents'), join(codexHome, 'agents'));
  rmSync(join(fixture.root, 'dist/codex/prompts'), { recursive: true });
  link(join(fixture.root, 'dist/codex/prompts'), join(codexHome, 'prompts'));
  const run = capture();
  const context = { ...fixture.context, env: { CODEX_HOME: codexHome } };
  expect(await main(['doctor'], run.io, context)).toBe(1);
  expect(run.out()).toContain(
    [
      'Codex: broken',
      '  marketplace: live',
      '  agents: live',
      `  prompts: broken (${join(codexHome, 'prompts')})`,
      '',
    ].join('\n'),
  );
});
