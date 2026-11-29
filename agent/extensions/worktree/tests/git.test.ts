/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- these conflict with vitest/prefer-strict-boolean-matchers; booleans are asserted with toBe(true|false) */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  aheadBehind,
  branchExists,
  currentBranch,
  isDirty,
  listWorktrees,
  parseAheadBehind,
  parseWorktreeList,
  recordBase,
  recordedBase,
  toplevel,
} from '../src/git.ts';
import { createSandbox, execReal, sh } from './fake-pi.ts';
import type { Sandbox } from './fake-pi.ts';

describe('parsers', () => {
  it('parses porcelain worktree lists', () => {
    const text =
      'worktree /r\nHEAD abc\nbranch refs/heads/main\n\nworktree /r.worktrees/x\nHEAD def\nbranch refs/heads/wt/x\n\nworktree /d\nHEAD 123\ndetached\n';
    expect(parseWorktreeList(text)).toStrictEqual([
      { path: '/r', head: 'abc', branch: 'main' },
      { path: '/r.worktrees/x', head: 'def', branch: 'wt/x' },
      { path: '/d', head: '123', branch: undefined },
    ]);
  });

  it('parses ahead and behind counts', () => {
    expect(parseAheadBehind('2\t3\n')).toStrictEqual({ behind: 2, ahead: 3 });
    expect(parseAheadBehind('nonsense')).toBeUndefined();
  });
});

describe('git wrappers on a real repository', () => {
  let sandbox: Sandbox;

  beforeEach(async () => {
    sandbox = await createSandbox();
  });
  afterEach(() => {
    sandbox.cleanup();
  });

  it('reads branch, toplevel, dirtiness and worktrees', async () => {
    const { repo, base } = sandbox;
    await expect(toplevel(execReal, repo)).resolves.toBe(repo);
    await expect(toplevel(execReal, base)).resolves.toBeUndefined();
    await expect(currentBranch(execReal, repo)).resolves.toBe('main');
    await expect(isDirty(execReal, repo)).resolves.toBe(false);
    writeFileSync(join(repo, 'b.txt'), 'b');
    await expect(isDirty(execReal, repo)).resolves.toBe(true);
    await expect(branchExists(execReal, repo, 'main')).resolves.toBe(true);
    await expect(branchExists(execReal, repo, 'nope')).resolves.toBe(false);
    const listed = await listWorktrees(execReal, repo);
    expect(listed.map((item) => [item.path, item.branch])).toStrictEqual([[repo, 'main']]);
  });

  it('counts commits ahead and behind', async () => {
    const { repo, base } = sandbox;
    const dir = join(base, 'wt');
    await sh(repo, 'git', ['worktree', 'add', '-q', '-b', 'wt/x', dir, 'main']);
    writeFileSync(join(dir, 'x.txt'), 'x');
    await sh(dir, 'git', ['add', '.']);
    await sh(dir, 'git', ['commit', '-q', '-m', 'x']);
    writeFileSync(join(repo, 'm.txt'), 'm');
    await sh(repo, 'git', ['add', '.']);
    await sh(repo, 'git', ['commit', '-q', '-m', 'm1']);
    writeFileSync(join(repo, 'm2.txt'), 'm');
    await sh(repo, 'git', ['add', '.']);
    await sh(repo, 'git', ['commit', '-q', '-m', 'm2']);
    await expect(aheadBehind(execReal, repo, 'main', 'wt/x')).resolves.toStrictEqual({ ahead: 1, behind: 2 });
  });

  it('records and reads the base', async () => {
    const { repo } = sandbox;
    await expect(recordedBase(execReal, repo, 'wt/x')).resolves.toBeUndefined();
    await recordBase(execReal, repo, 'wt/x', 'main');
    await expect(recordedBase(execReal, repo, 'wt/x')).resolves.toBe('main');
  });
});
