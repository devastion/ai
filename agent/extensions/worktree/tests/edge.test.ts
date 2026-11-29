/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- these conflict with vitest/prefer-strict-boolean-matchers; booleans are asserted with toBe(true|false) */
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, createSandbox, sh } from './fake-pi.ts';
import type { Harness, HarnessOptions, Sandbox } from './fake-pi.ts';

async function commitIn(dir: string, file: string, text: string): Promise<void> {
  writeFileSync(join(dir, file), text);
  await sh(dir, 'git', ['add', '.']);
  await sh(dir, 'git', ['commit', '-q', '-m', `edit ${file}`]);
}

function exists(...parts: string[]): boolean {
  return existsSync(join(...parts));
}

function mentions(h: Harness, text: string): boolean {
  return h.notifications.some((n) => n.message.includes(text));
}

describe('/worktree edge cases', () => {
  let sandbox: Sandbox;

  beforeEach(async () => {
    sandbox = await createSandbox();
  });
  afterEach(() => {
    sandbox.cleanup();
  });

  function wtDir(name: string): string {
    return join(`${sandbox.repo}.worktrees`, name);
  }

  function harness(options: Partial<HarnessOptions> = {}): Harness {
    return createHarness({ cwd: sandbox.repo, ...options });
  }

  it('checks the number of arguments', async () => {
    const h = harness();
    await h.command('new a b c');
    expect(h.last()).toBe('Usage: /worktree new <name> [base]');
    await h.command('new');
    expect(h.last()).toBe('Usage: /worktree new <name> [base]');
    await h.command('switch');
    expect(h.last()).toBe('Usage: /worktree switch <name>');
    await h.command('switch a b');
    expect(h.last()).toBe('Usage: /worktree switch <name>');
    await h.command('remove a b');
    expect(h.last()).toBe('Usage: /worktree remove <name>');
  });

  it('refuses "new auth fix" because fix is not a local branch', async () => {
    const h = harness();
    await h.command('new auth fix');
    expect(h.last()).toBe('Base "fix" is not a local branch.');
    expect(exists(`${sandbox.repo}.worktrees`)).toBe(false);
  });

  it('validates the base', async () => {
    const h = harness();
    await h.command('new x --detach');
    expect(h.last()).toContain('not a local branch');
    await h.command('new x nonexistent');
    expect(h.last()).toContain('not a local branch');
    await sh(sandbox.repo, 'git', ['branch', 'other']);
    await h.command('new x other');
    expect(h.core.entries.at(-1)?.data).toMatchObject({ base: 'other' });
  });

  it('reports a failing merge that is not a conflict with the git output', async () => {
    const h = harness({ answers: { select: 'Merge into main locally' } });
    await h.command('new x');
    await commitIn(wtDir('x'), 'x.txt', 'x');
    // Unsigned commits make git refuse the merge without starting one.
    await sh(sandbox.repo, 'git', ['config', 'merge.verifySignatures', 'true']);
    await h.command('done', wtDir('x'));
    expect(h.last()).toContain('git merge wt/x failed');
    expect(h.last()).not.toContain('Merge conflicts');
    expect(exists(wtDir('x'))).toBe(true);
  });

  it('uses a configured root, also through a symlink', async () => {
    const real = join(sandbox.base, 'real');
    mkdirSync(real);
    symlinkSync(real, join(sandbox.base, 'link'));
    const h = harness({ config: { root: join(sandbox.base, 'link') } });
    await h.command('new x');
    expect(exists(real, 'x')).toBe(true);
    await h.command('list');
    expect(h.last()).toContain('wt/x');
    await h.command('switch x');
    expect(h.last()).toBe(`Worktree ready. Run (copied): cd ${join(real, 'x')} && pi`);
  });

  it('refuses a relative root', async () => {
    const h = harness({ config: { root: 'relative/dir' } });
    await h.command('new x');
    expect(h.last()).toContain('must be an absolute path');
  });

  it('refuses done, remove and setup without a UI', async () => {
    const h = harness({ hasUI: false, config: { setup: [['touch', 'setup-ran']] } });
    await h.command('new x');
    expect(mentions(h, 'Setup skipped in x: no UI')).toBe(true);
    expect(exists(wtDir('x'), 'setup-ran')).toBe(false);
    await h.command('done', wtDir('x'));
    expect(h.last()).toBe('Cancelled.');
    expect(exists(wtDir('x'))).toBe(true);
    await h.command('remove x');
    expect(h.last()).toBe('Removing a worktree needs a UI to confirm.');
    expect(exists(wtDir('x'))).toBe(true);
    expect(h.prompts).toStrictEqual([]);
  });

  it('records the entry and reports what was skipped when copying fails after the add', async () => {
    symlinkSync(join(sandbox.repo, 'a.txt'), join(sandbox.repo, 'link.txt'));
    const h = harness({ config: { copy: ['link.txt'], setup: [['touch', 'setup-ran']] } });
    await h.command('new x');
    expect(h.last()).toContain('was created at');
    expect(h.last()).toContain('copying files failed');
    expect(h.last()).toContain('Setup was skipped');
    expect(h.core.entries).toHaveLength(1);
    expect(exists(wtDir('x'))).toBe(true);
    expect(exists(wtDir('x'), 'setup-ran')).toBe(false);
  });

  it('ignores a worktree:created entry for another directory', async () => {
    const h = harness();
    await h.command('new x');
    h.core.entries.push({
      type: 'worktree:created',
      data: { name: 'x', dir: '/elsewhere/x', branch: 'wt/x', base: 'bogus' },
    });
    await h.command('list');
    expect(h.last()).toContain('base main');
  });

  it('passes the command signal to every git call', async () => {
    const controller = new AbortController();
    const h = harness({ signal: controller.signal });
    await h.command('new x');
    expect(h.execOptions.length).toBeGreaterThan(0);
    expect(h.execOptions.every((o) => o?.signal === controller.signal)).toBe(true);
  });
});
