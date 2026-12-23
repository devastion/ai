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
