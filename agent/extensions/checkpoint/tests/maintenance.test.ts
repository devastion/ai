/* oxlint-disable eslint/no-await-in-loop, vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- booleans are asserted with toStrictEqual on the value */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { deleteStaleSessions, gcIfDue, GC_MARKER, trimChain } from '../src/maintenance.ts';
import { Shadow, realGitRunner, shadowDirFor } from '../src/shadow.ts';
import { commitTree, readChain } from '../src/snapshot.ts';
import { encodeMeta } from '../src/summary.ts';
import { createWorkspace, gitAvailable, write } from './workspace.ts';
import type { Workspace } from './workspace.ts';

const DAY = 86_400;
// The 101-commit test spawns about 500 git processes in sequence: 4.4 s alone, over the 5 s default under load.
const SLOW_GIT_TEST_MS = 30_000;
const workspaces: Workspace[] = [];

async function setup(sessionId = 's1'): Promise<{ workspace: Workspace; shadow: Shadow }> {
  const workspace = createWorkspace();
  workspaces.push(workspace);
  write(workspace.project, 'a.ts', 'a');
  const dir = await shadowDirFor(workspace.shadowRoot, workspace.project);
  const shadow = new Shadow({ dir, workTree: workspace.project, sessionId, run: realGitRunner, timeoutMs: 20_000 });
  await shadow.ensure([]);
  return { workspace, shadow };
}

async function emptyTree(shadow: Shadow): Promise<string> {
  const tree = await shadow.gitLine(['hash-object', '-t', 'tree', '-w', '--stdin'], { input: '' });
  return tree;
}

/** A chain of `count` commits, each with its own tree. Returns the trees, oldest first. */
async function addCommits(shadow: Shadow, count: number): Promise<string[]> {
  const trees: string[] = [];
  let parent: string | undefined;
  for (let turn = 0; turn < count; turn += 1) {
    const blob = await shadow.gitLine(['hash-object', '-w', '--stdin'], { input: `blob ${String(turn)}` });
    const tree = await shadow.gitLine(['mktree'], { input: `100644 blob ${blob}\tf${String(turn)}\n` });
    trees.push(tree);
    const meta = { session: shadow.sessionId, turn, entryId: 'entry', reason: 'auto' } as const;
    parent = await commitTree(shadow, tree, meta, parent);
  }
  return trees;
}

describe.runIf(gitAvailable())('trimChain', () => {
  afterEach(() => {
    for (const workspace of workspaces.splice(0)) {
      workspace.cleanup();
    }
  });

  it(
    'rewrites 101 commits to the newest 100 with the same trees',
    async () => {
      const { shadow } = await setup();
      const trees = await addCommits(shadow, 101);
      await expect(trimChain(shadow, 100)).resolves.toBe(true);
      const chain = await readChain(shadow);
      expect(chain).toHaveLength(100);
      expect(chain.map((record) => record.tree)).toStrictEqual(trees.slice(1));
      expect(chain.at(0)?.message).toBe(encodeMeta({ session: 's1', turn: 1, entryId: 'entry', reason: 'auto' }));
      const roots = await shadow.gitLine(['rev-list', '--max-parents=0', shadow.ref]);
      expect(roots.split('\n')).toHaveLength(1);
      await expect(trimChain(shadow, 100)).resolves.toBe(false);
    },
    SLOW_GIT_TEST_MS,
  );
});

describe.runIf(gitAvailable())('deleteStaleSessions', () => {
  it('deletes refs and index files older than the limit, except the current session', async () => {
    const { shadow } = await setup('current');
    const old = new Date((Math.floor(Date.now() / 1000) - 15 * DAY) * 1000).toISOString();
    const tree = await emptyTree(shadow);
    const oldCommit = await shadow.gitLine(['commit-tree', tree, '-m', 'old'], {
      env: { GIT_COMMITTER_DATE: old, GIT_AUTHOR_DATE: old },
    });
    await shadow.git(['update-ref', 'refs/pi/stale', oldCommit]);
    await shadow.git(['update-ref', 'refs/pi/current', oldCommit]);
    const fresh = await shadow.gitLine(['commit-tree', tree, '-m', 'new']);
    await shadow.git(['update-ref', 'refs/pi/fresh', fresh]);
    writeFileSync(shadow.indexPath('stale'), 'x');
    writeFileSync(shadow.indexPath('fresh'), 'x');
    const deleted = await deleteStaleSessions(shadow, defaultConfig(), Math.floor(Date.now() / 1000));
    expect(deleted).toStrictEqual(['stale']);
    const refs = await shadow.git(['for-each-ref', '--format=%(refname)', 'refs/pi/']);
    expect(refs.split('\n').filter((line) => line !== '')).toStrictEqual(['refs/pi/current', 'refs/pi/fresh']);
    expect(existsSync(shadow.indexPath('stale'))).toBe(false);
    expect(existsSync(shadow.indexPath('fresh'))).toBe(true);
  });
});

describe.runIf(gitAvailable())('gcIfDue', () => {
  it('runs once a day', async () => {
    const { shadow } = await setup();
    const now = Math.floor(Date.now() / 1000);
    await expect(gcIfDue(shadow, defaultConfig(), now)).resolves.toBe(true);
    expect(readFileSync(join(shadow.dir, GC_MARKER), 'utf8').trim()).toBe(String(now));
    await expect(gcIfDue(shadow, defaultConfig(), now + 60)).resolves.toBe(false);
    await expect(gcIfDue(shadow, defaultConfig(), now + DAY)).resolves.toBe(true);
  });
});
