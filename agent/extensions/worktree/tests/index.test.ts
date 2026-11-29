/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- these conflict with vitest/prefer-strict-boolean-matchers; booleans are asserted with toBe(true|false) */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SSH_STATUS_EVENT } from '@devastion/pi-lib';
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

describe('/worktree', () => {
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

  it('creates a worktree on a new branch from the current branch (1)', async () => {
    const h = harness();
    await h.command('new auth-fix');
    expect(existsSync(wtDir('auth-fix'))).toBe(true);
    await expect(sh(wtDir('auth-fix'), 'git', ['branch', '--show-current'])).resolves.toBe('wt/auth-fix');
    expect(h.core.entries).toStrictEqual([
      {
        type: 'worktree:created',
        data: { name: 'auth-fix', dir: wtDir('auth-fix'), branch: 'wt/auth-fix', base: 'main' },
      },
    ]);
    expect(h.last()).toBe(`Worktree ready. Run (copied): cd ${wtDir('auth-fix')} && pi`);
    expect(h.clipboard).toStrictEqual([`cd ${wtDir('auth-fix')} && pi`]);
  });

  it('refuses a name that is not kebab-case (2)', async () => {
    const h = harness();
    await h.command('new Auth Fix');
    expect(h.last()).toContain('kebab-case');
    expect(existsSync(`${sandbox.repo}.worktrees`)).toBe(false);
  });

  it('refuses a name that exists (3)', async () => {
    const h = harness();
    await h.command('new auth-fix');
    await h.command('new auth-fix');
    expect(h.last()).toContain('already exists');
  });

  it('refuses outside a git repository', async () => {
    const h = harness({ cwd: sandbox.base });
    await h.command('new x');
    expect(h.last()).toBe('Not inside a git repository.');
  });

  it('lists dirty state and ahead/behind, and marks the current worktree (4)', async () => {
    const h = harness();
    await h.command('new one');
    await h.command('new two');
    await commitIn(wtDir('one'), 'x.txt', 'x');
    await commitIn(sandbox.repo, 'm.txt', 'm');
    writeFileSync(join(wtDir('two'), 'dirty.txt'), 'd');
    await h.command('list');
    const lines = h.last().split('\n');
    expect(lines[0]).toMatch(/^ {2}one {2}wt\/one {2}base main {2}clean, 1 ahead, 1 behind/u);
    expect(lines[1]).toMatch(/^ {2}two {2}wt\/two {2}base main {2}dirty, 0 ahead, 1 behind/u);
    await h.command('list', wtDir('two'));
    expect(h.last().split('\n')[1]).toMatch(/^\* two/u);
  });

  it('stops done when there are uncommitted changes (5)', async () => {
    const h = harness({ answers: { select: 'Cancel' } });
    await h.command('new x');
    writeFileSync(join(wtDir('x'), 'u.txt'), 'u');
    await h.command('done', wtDir('x'));
    expect(h.last()).toBe('Commit or discard changes first (/commit).');
    expect(h.prompts).toStrictEqual([]);
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('refuses done outside a worktree', async () => {
    const h = harness();
    await h.command('done');
    expect(h.last()).toContain('inside a worktree');
  });

  it('merges with --no-ff, removes the worktree and deletes the branch with -d (6)', async () => {
    const h = harness({ answers: { select: 'Merge into main locally' } });
    await h.command('new x');
    await commitIn(wtDir('x'), 'x.txt', 'x');
    await h.command('done', wtDir('x'));
    expect(h.prompts[0]).toStrictEqual({
      kind: 'select',
      title: 'Finish worktree x',
      message: 'Merge into main locally|Keep branch, remove worktree|Cancel',
    });
    expect(existsSync(wtDir('x'))).toBe(false);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toBe('');
    await expect(sh(sandbox.repo, 'git', ['log', '-1', '--pretty=%P'])).resolves.toMatch(/ /u);
    expect(readFileSync(join(sandbox.repo, 'x.txt'), 'utf8')).toBe('x');
    expect(h.last()).toBe(`Worktree ready. Run (copied): cd ${sandbox.repo} && pi`);
  });

  it('refuses to merge into a dirty main checkout or the wrong branch', async () => {
    const h = harness({ answers: { select: 'Merge into main locally' } });
    await h.command('new x');
    await commitIn(wtDir('x'), 'x.txt', 'x');
    writeFileSync(join(sandbox.repo, 'a.txt'), 'changed');
    await h.command('done', wtDir('x'));
    expect(h.last()).toContain('uncommitted changes');
    await sh(sandbox.repo, 'git', ['checkout', '-q', '.']);
    await sh(sandbox.repo, 'git', ['checkout', '-q', '-b', 'other']);
    await h.command('done', wtDir('x'));
    expect(h.last()).toContain('not on main');
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('aborts a conflicting merge and leaves worktree and branch (7)', async () => {
    const h = harness({ answers: { select: 'Merge into main locally' } });
    await h.command('new x');
    await commitIn(wtDir('x'), 'a.txt', 'from worktree\n');
    await commitIn(sandbox.repo, 'a.txt', 'from main\n');
    await h.command('done', wtDir('x'));
    expect(h.last()).toBe('Merge conflicts; resolve in the worktree (/resolve-conflicts) and retry.');
    expect(existsSync(wtDir('x'))).toBe(true);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toContain('wt/x');
    await expect(sh(sandbox.repo, 'git', ['status', '--porcelain'])).resolves.toBe('');
    expect(readFileSync(join(sandbox.repo, 'a.txt'), 'utf8')).toBe('from main\n');
  });

  it('keeps the branch when asked (8)', async () => {
    const h = harness({ answers: { select: 'Keep branch, remove worktree' } });
    await h.command('new x');
    await commitIn(wtDir('x'), 'x.txt', 'x');
    await h.command('done', wtDir('x'));
    expect(existsSync(wtDir('x'))).toBe(false);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toContain('wt/x');
    expect(exists(sandbox.repo, 'x.txt')).toBe(false);
  });

  it('leaves everything when done is cancelled', async () => {
    const h = harness({ answers: { select: 'Cancel' } });
    await h.command('new x');
    await h.command('done', wtDir('x'));
    expect(h.last()).toBe('Cancelled.');
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('refuses to remove a dirty worktree without the typed confirmation (9)', async () => {
    const h = harness({ answers: { input: 'yes' } });
    await h.command('new x');
    writeFileSync(join(wtDir('x'), 'u.txt'), 'u');
    await h.command('remove x');
    expect(h.last()).toContain('type "discard x"');
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('force-removes a dirty worktree after the typed confirmation and keeps the branch', async () => {
    const h = harness({ answers: { input: 'discard x' } });
    await h.command('new x');
    writeFileSync(join(wtDir('x'), 'u.txt'), 'u');
    await h.command('remove x');
    expect(existsSync(wtDir('x'))).toBe(false);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toContain('wt/x');
  });

  it('removes a clean worktree after confirmation and keeps the branch', async () => {
    const h = harness({ answers: { confirm: true } });
    await h.command('new x');
    await h.command('remove x');
    expect(h.prompts[0]).toStrictEqual({
      kind: 'confirm',
      title: 'Remove worktree x?',
      message: 'The branch wt/x is kept.',
    });
    expect(existsSync(wtDir('x'))).toBe(false);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toContain('wt/x');
  });

  it('keeps a clean worktree when the removal is declined', async () => {
    const h = harness({ answers: { confirm: false } });
    await h.command('new x');
    await h.command('remove x');
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('refuses a copy list with a secret file before creating anything (10)', async () => {
    writeFileSync(join(sandbox.repo, '.env'), 'SECRET=1');
    const h = harness({ config: { copy: ['.env'] } });
    await h.command('new x');
    expect(h.last()).toContain('never copied');
    expect(existsSync(wtDir('x'))).toBe(false);
    await expect(sh(sandbox.repo, 'git', ['branch', '--list', 'wt/x'])).resolves.toBe('');
  });

  it('copies allowed files and refuses key files and paths outside the repo', async () => {
    writeFileSync(join(sandbox.repo, '.env.example'), 'A=');
    const ok = harness({ config: { copy: ['.env.example', 'missing.txt'] } });
    await ok.command('new x');
    const copied = join(wtDir('x'), '.env.example');
    expect(readFileSync(copied, 'utf8')).toBe('A=');
    expect(mentions(ok, 'missing.txt')).toBe(true);
    for (const bad of ['certs/server.key', 'id_rsa', '../outside', '/etc/passwd']) {
      const h = harness({ config: { copy: [bad] } });
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential cases
      await h.command('new y');
      expect(h.last()).toContain('Config "copy"');
    }
  });

  it('refuses every command while ssh is active (11)', async () => {
    const h = harness();
    await h.start();
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/srv' } });
    await h.command('new x');
    expect(h.last()).toContain('ssh');
    expect(existsSync(wtDir('x'))).toBe(false);
    // oxlint-disable-next-line unicorn/no-null -- the ssh status contract uses null for "no session"
    h.core.events.emit(SSH_STATUS_EVENT, { active: null });
    await h.command('new x');
    expect(existsSync(wtDir('x'))).toBe(true);
  });

  it('creates the worktree and skips setup when it is declined (12)', async () => {
    const h = harness({
      config: { setup: [['touch', 'setup-ran']] },
      answers: { confirm: false },
    });
    await h.command('new x');
    expect(h.prompts[0]?.title).toBe('Run setup in x: touch setup-ran?');
    expect(existsSync(wtDir('x'))).toBe(true);
    expect(exists(wtDir('x'), 'setup-ran')).toBe(false);
  });

  it('runs setup after confirmation, and stops on failure', async () => {
    const h = harness({
      config: { setup: [['touch', 'setup-ran'], ['false'], ['touch', 'never']] },
      answers: { confirm: true },
    });
    await h.command('new x');
    expect(exists(wtDir('x'), 'setup-ran')).toBe(true);
    expect(exists(wtDir('x'), 'never')).toBe(false);
    expect(mentions(h, 'later setup commands skipped')).toBe(true);
  });

  it('switch tells how to continue in an existing worktree', async () => {
    const h = harness();
    await h.command('new x');
    await h.command('switch x');
    expect(h.last()).toBe(`Worktree ready. Run (copied): cd ${wtDir('x')} && pi`);
    await h.command('switch nope');
    expect(h.last()).toBe('No worktree named "nope".');
  });

  it('falls back to a plain notification when the clipboard fails', async () => {
    const h = harness({ clipboardFails: true });
    await h.command('new x');
    expect(h.last()).toBe(`Worktree ready. Run: cd ${wtDir('x')} && pi`);
    await h.command('switch x');
    expect(h.last()).toBe(`Worktree ready. Run: cd ${wtDir('x')} && pi`);
    expect(h.clipboard).toStrictEqual([]);
  });

  it('shows usage for an unknown subcommand', async () => {
    const h = harness();
    await h.command('');
    expect(h.last()).toContain('Usage: /worktree');
  });
});
