import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  addWorktree,
  applyDiff,
  ffOnly,
  hasCommitsAfter,
  isAncestor,
  isClean,
  isolatePreflight,
  knowledgeDiffs,
  mergeInto,
  worktreeRoot,
} from '../../lib/issue-git.ts';
import type { GitRun } from '../../lib/issue-git.ts';

// Temporary repositories must not depend on the developer's git config.
const config = join(mkdtempSync(join(tmpdir(), 'git-home-')), 'gitconfig');
writeFileSync(config, '');
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: config,
  GIT_CONFIG_NOSYSTEM: '1',
};

const run: GitRun = async (args, cwd) => {
  const result = spawnSync('git', [...args], { cwd, env, encoding: 'utf8' });
  return {
    code: result.status ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

function git(cwd: string, ...args: Array<string>): string {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(result.stderr);
  }
  return result.stdout.trim();
}

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'issue-git-'));
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  writeFileSync(join(dir, 'AGENTS.md'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  return dir;
}

describe('issue git helpers', () => {
  it('roots worktrees under XDG data', () => {
    expect(worktreeRoot({ XDG_DATA_HOME: '/data' })).toBe(
      '/data/agent/worktrees',
    );
  });

  it('creates a worktree once and refuses linked worktrees', async () => {
    const main = repo();
    const checked = await isolatePreflight(run, main);
    if (!checked.ok) {
      throw new Error(checked.reason);
    }
    const path = join(mkdtempSync(join(tmpdir(), 'wt-')), 'issue-1');
    expect(
      (await addWorktree(run, main, path, 'issue/1-x', checked.head)).ok,
    ).toBe(true);
    expect((await isolatePreflight(run, path)).ok).toBe(false);
    expect(
      (await addWorktree(run, main, path, 'issue/1-y', checked.head)).ok,
    ).toBe(false);
    expect(
      (await addWorktree(run, main, `${path}-2`, 'issue/1-x', checked.head)).ok,
    ).toBe(false);
  });

  it('aborts conflicting merges and fast-forwards', async () => {
    const main = repo();
    const base = git(main, 'rev-parse', 'HEAD');
    const path = join(mkdtempSync(join(tmpdir(), 'wt-')), 'issue-2');
    git(main, 'worktree', 'add', '-b', 'issue/2', path, base);
    writeFileSync(join(path, 'AGENTS.md'), 'two\n');
    git(path, 'commit', '-am', 'change');
    expect(await hasCommitsAfter(run, path, base, 'issue/2')).toBe(true);
    writeFileSync(join(main, 'AGENTS.md'), 'three\n');
    git(main, 'commit', '-am', 'conflict');
    expect(await mergeInto(run, path, 'main')).toBe(false);
    expect(await isClean(run, path)).toBe(true);
    git(main, 'reset', '--hard', base);
    expect(await ffOnly(run, main, 'issue/2')).toBe(true);
    expect(await isAncestor(run, main, 'issue/2', 'main')).toBe(true);
  });

  it('accepts only AGENTS.md and decision diffs and applies them', async () => {
    const main = repo();
    const fence = '```';
    const outcome = `## Knowledge updates\n${fence}diff\n--- a/AGENTS.md\n+++ b/AGENTS.md\n@@ -1 +1 @@\n-one\n+uno\n${fence}\n${fence}diff\n--- a/src/x.ts\n+++ b/src/x.ts\n@@ -1 +1 @@\n-a\n+b\n${fence}`;
    const diffs = knowledgeDiffs(outcome);
    expect(diffs.map((item) => item.allowed)).toEqual([true, false]);
    const rename = `## Knowledge updates\n${fence}diff\n--- a/AGENTS.md\n+++ b/AGENTS.md\n@@ -1 +1 @@\n-one\n+uno\ndiff --git a/src/x.ts b/src/y.ts\nsimilarity index 100%\nrename from src/x.ts\nrename to src/y.ts\n${fence}`;
    const chmod = `## Knowledge updates\n${fence}diff\ndiff --git a/AGENTS.md b/AGENTS.md\nold mode 100644\nnew mode 100755\n${fence}`;
    const unprefixed = `## Knowledge updates\n${fence}diff\n--- docs/decisions/x.md\n+++ docs/decisions/x.md\n@@ -1 +1 @@\n-a\n+b\n${fence}`;
    expect(
      [rename, chmod, unprefixed].map(
        (text) => knowledgeDiffs(text)[0]?.allowed,
      ),
    ).toEqual([false, false, false]);
    expect(await applyDiff(run, main, diffs[0]?.diff ?? '')).toBeUndefined();
    expect(readFileSync(join(main, 'AGENTS.md'), 'utf8')).toBe('uno\n');
    expect(await applyDiff(run, main, diffs[0]?.diff ?? '')).toMatch(/./u);
  });
});
