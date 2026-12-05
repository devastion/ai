import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, createSandbox } from './fake-pi.ts';
import type { Harness, HarnessOptions, Sandbox } from './fake-pi.ts';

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
