/* oxlint-disable typescript/require-await, require-await, vitest/prefer-to-be-falsy -- booleans are asserted with toStrictEqual on the value */
import { chmodSync, existsSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { Shadow, realGitRunner, shadowDirFor } from '../src/shadow.ts';
import { readChain, takeSnapshot } from '../src/snapshot.ts';
import type { SnapshotOutcome } from '../src/snapshot.ts';
import { createWorkspace, gitAvailable, userGit, write } from './workspace.ts';
import type { Workspace } from './workspace.ts';

const MB = 1024 * 1024;

const workspaces: Workspace[] = [];

async function setup(sessionId = 's1'): Promise<{ workspace: Workspace; shadow: Shadow }> {
  const workspace = createWorkspace();
  workspaces.push(workspace);
  const dir = await shadowDirFor(workspace.shadowRoot, workspace.project);
  const shadow = new Shadow({
    dir,
    workTree: workspace.project,
    sessionId,
    run: realGitRunner,
    timeoutMs: 20_000,
  });
  return { workspace, shadow };
}

async function snap(shadow: Shadow, config = defaultConfig()): Promise<SnapshotOutcome> {
  return takeSnapshot(shadow, config, {
    meta: { session: shadow.sessionId, turn: 1, entryId: 'entry', reason: 'auto' },
  });
}

type Created = Extract<SnapshotOutcome, { kind: 'created' }>;

async function created(shadow: Shadow, config = defaultConfig()): Promise<Created> {
  const outcome = await snap(shadow, config);
  if (outcome.kind !== 'created') {
    throw new Error(`expected a created snapshot, got ${outcome.kind}`);
  }
  return outcome;
}

async function filesIn(shadow: Shadow, tree: string): Promise<string[]> {
  const out = await shadow.git(['ls-tree', '-r', '--name-only', tree]);
  return out.split('\n').filter((line) => line !== '');
}

describe.runIf(gitAvailable())('takeSnapshot', () => {
  afterEach(() => {
    for (const workspace of workspaces.splice(0)) {
      workspace.cleanup();
    }
  });

  it('snapshots a directory that is not a git repository', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'one');
    write(workspace.project, 'src/b.ts', 'two');
    const outcome = await created(shadow);
    expect(existsSync(join(workspace.project, '.git'))).toBe(false);
    expect(outcome.filesChanged).toBe(2);
    await expect(filesIn(shadow, outcome.tree)).resolves.toStrictEqual(['a.ts', 'src/b.ts']);
  });

  it('reuses the commit when nothing changed', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'one');
    const first = await created(shadow);
    const second = await snap(shadow);
    expect(second).toStrictEqual({ kind: 'reused', commit: first.commit, tree: first.tree });
    await expect(readChain(shadow)).resolves.toHaveLength(1);
    write(workspace.project, 'a.ts', 'changed');
    await created(shadow);
    await expect(readChain(shadow)).resolves.toHaveLength(2);
  });

  it('keeps secrets, dependencies and gitignored files out', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    write(project, 'keep.ts', 'x');
    write(project, '.env', 'TOKEN=1');
    write(project, '.env.local', 'TOKEN=2');
    write(project, '.env.example', 'TOKEN=');
    write(project, 'deploy/id_rsa', 'k');
    write(project, 'cert.pem', 'k');
    write(project, '.npmrc', '//registry:_authToken=x');
    write(project, 'node_modules/pkg/index.js', 'x');
    write(project, 'dist/out.js', 'x');
    write(project, '.DS_Store', 'x');
    write(project, 'out.log', 'noise');
    write(project, '.gitignore', 'out.log\n');
    write(project, 'custom.tmp', 'x');
    const outcome = await created(shadow, { ...defaultConfig(), extraExcludes: ['*.tmp'] });
    await expect(filesIn(shadow, outcome.tree)).resolves.toStrictEqual(['.env.example', '.gitignore', 'keep.ts']);
  });

  it('skips files over the size limit and says which', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'small.ts', 'x');
    write(workspace.project, 'big.bin', Buffer.alloc(8 * MB));
    const outcome = await created(shadow);
    expect(outcome.skipped).toStrictEqual(['big.bin']);
    await expect(filesIn(shadow, outcome.tree)).resolves.toStrictEqual(['small.ts']);
  });

  it('drops a stale version when a tracked file grows past the limit', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'data.bin', 'small');
    write(workspace.project, 'other.ts', 'x');
    await created(shadow);
    write(workspace.project, 'data.bin', Buffer.alloc(8 * MB));
    const outcome = await created(shadow);
    await expect(filesIn(shadow, outcome.tree)).resolves.toStrictEqual(['other.ts']);
  });

  it('records deletions', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'one');
    write(workspace.project, 'b.ts', 'two');
    await created(shadow);
    rmSync(join(workspace.project, 'b.ts'));
    const outcome = await created(shadow);
    await expect(filesIn(shadow, outcome.tree)).resolves.toStrictEqual(['a.ts']);
  });

  it('skips the snapshot above maxFiles', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', '1');
    write(workspace.project, 'b.ts', '2');
    const outcome = await snap(shadow, { ...defaultConfig(), maxFiles: 1 });
    expect(outcome).toStrictEqual({ kind: 'too-many', count: 2 });
    await expect(readChain(shadow)).resolves.toHaveLength(0);
  });

  it('leaves the user repository untouched', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    userGit(project, 'init', '-q');
    write(project, 'a.ts', 'one');
    userGit(project, 'add', 'a.ts');
    userGit(project, 'commit', '-q', '-m', 'first');
    write(project, 'a.ts', 'two');
    userGit(project, 'stash', 'push', '-q', '-m', 'saved');
    write(project, 'a.ts', 'three');
    write(project, 'new.ts', 'new');
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(join(project, '.git', 'index'), old, old);
    const indexPath = join(project, '.git', 'index');
    const before = {
      status: userGit(project, 'status', '--porcelain=v2', '--branch'),
      stash: userGit(project, 'stash', 'list'),
      log: userGit(project, 'log', '--oneline', '--all'),
    };
    // `git status` may refresh the index, so read it after those calls and before the next ones.
    const indexBefore = { mtime: statSync(indexPath).mtimeMs, bytes: readFileSync(indexPath).toString('hex') };
    await created(shadow);
    write(project, 'a.ts', 'four');
    await created(shadow);
    expect(statSync(indexPath).mtimeMs).toBe(indexBefore.mtime);
    expect(readFileSync(indexPath).toString('hex')).toBe(indexBefore.bytes);
    expect(userGit(project, 'status', '--porcelain=v2', '--branch')).toBe(before.status);
    expect(userGit(project, 'stash', 'list')).toBe(before.stash);
    expect(userGit(project, 'log', '--oneline', '--all')).toBe(before.log);
  });

  it('never runs project hooks, even one placed in the shadow repo', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    userGit(project, 'init', '-q');
    const marker = join(project, 'hook-ran');
    const hook = `#!/bin/sh\ntouch '${marker}'\n`;
    for (const name of ['pre-commit', 'post-commit', 'commit-msg']) {
      write(project, `.git/hooks/${name}`, hook);
      chmodSync(join(project, '.git/hooks', name), 0o755);
    }
    write(project, 'a.ts', 'one');
    await created(shadow);
    write(shadow.dir, 'hooks/pre-commit', hook);
    chmodSync(join(shadow.dir, 'hooks/pre-commit'), 0o755);
    write(project, 'a.ts', 'two');
    await created(shadow);
    expect(existsSync(marker)).toBe(false);
  });
});
