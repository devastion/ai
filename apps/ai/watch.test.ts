import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { expect, test, vi } from 'vitest';

import { watchBuild } from './watch.ts';

function vault(
  files: Record<string, string>,
  onTestFinished: (fn: () => void) => void,
) {
  const root = mkdtempSync(join(tmpdir(), 'ai-watch-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const skill = (name: string, body = 'Body') =>
  `---\nname: ${name}\ndescription: x\n---\n${body}\n`;
const domains = [{ name: 'a', requires: [] }];
const within = { timeout: 2000, interval: 50 };

async function start(root: string, onTestFinished: (fn: () => void) => void) {
  const err: Array<string> = [];
  const watcher = watchBuild({
    root,
    domains,
    names: [],
    io: {
      stdout: () => {},
      stderr: (text) => void err.push(text),
    },
  });
  onTestFinished(() => watcher.close());
  // FSEvents can drop changes made in the first moments of a watch.
  await sleep(300);
  return { err: () => err.join('') };
}

test('build --watch rebuilds dist/ when a skill changes', async ({
  onTestFinished,
}) => {
  const root = vault(
    { 'domains/a/skills/alpha/SKILL.md': skill('alpha', 'Before') },
    onTestFinished,
  );
  const run = await start(root, onTestFinished);
  const built = join(root, 'dist/pi/skills/alpha/SKILL.md');
  expect(readFileSync(built, 'utf8')).toBe(skill('alpha', 'Before'));

  writeFileSync(
    join(root, 'domains/a/skills/alpha/SKILL.md'),
    skill('alpha', 'After'),
  );
  await vi.waitFor(
    () => expect(readFileSync(built, 'utf8')).toBe(skill('alpha', 'After')),
    within,
  );
  expect(run.err()).toBe('');
});

test('build --watch rebuilds the marketplace too', async ({
  onTestFinished,
}) => {
  const root = vault(
    { 'domains/a/skills/alpha/SKILL.md': skill('alpha', 'Before') },
    onTestFinished,
  );
  await start(root, onTestFinished);
  const built = join(root, 'dist/marketplace/plugins/a/skills/alpha/SKILL.md');
  writeFileSync(
    join(root, 'domains/a/skills/alpha/SKILL.md'),
    skill('alpha', 'After'),
  );
  await vi.waitFor(
    () => expect(readFileSync(built, 'utf8')).toBe(skill('alpha', 'After')),
    within,
  );
});

test('build --watch reports a failed rebuild and keeps watching', async ({
  onTestFinished,
}) => {
  const root = vault(
    { 'domains/a/skills/alpha/SKILL.md': skill('alpha') },
    onTestFinished,
  );
  const run = await start(root, onTestFinished);

  mkdirSync(join(root, 'domains/a/skills/broken'));
  await vi.waitFor(
    () => expect(run.err()).toMatch(/Missing entry point/),
    within,
  );
  writeFileSync(
    join(root, 'domains/a/skills/broken/SKILL.md'),
    skill('broken'),
  );
  await vi.waitFor(
    () =>
      expect(
        readFileSync(join(root, 'dist/pi/skills/broken/SKILL.md'), 'utf8'),
      ).toBe(skill('broken')),
    within,
  );
});
