/* oxlint-disable vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy -- booleans are asserted with toStrictEqual on the value */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defaultConfig } from '../src/config.ts';
import { applyRestore, diffSinceCheckpoint, planRestore } from '../src/restore.ts';
import { Shadow, realGitRunner, shadowDirFor } from '../src/shadow.ts';
import { readChain, takeSnapshot } from '../src/snapshot.ts';
import { createWorkspace, gitAvailable, userGit, write } from './workspace.ts';
import type { Workspace } from './workspace.ts';

const config = defaultConfig();
const meta = { session: 's1', turn: 1, entryId: 'entry' };
const workspaces: Workspace[] = [];

async function setup(): Promise<{ workspace: Workspace; shadow: Shadow }> {
  const workspace = createWorkspace();
  workspaces.push(workspace);
  const dir = await shadowDirFor(workspace.shadowRoot, workspace.project);
  const shadow = new Shadow({
    dir,
    workTree: workspace.project,
    sessionId: 's1',
    run: realGitRunner,
    timeoutMs: 20_000,
  });
  return { workspace, shadow };
}

function read(project: string, path: string): string | undefined {
  const full = join(project, path);
  return existsSync(full) ? readFileSync(full, 'utf8') : undefined;
}

async function snapshotTree(shadow: Shadow): Promise<string> {
  const outcome = await takeSnapshot(shadow, config, { meta: { ...meta, reason: 'auto' } });
  if (outcome.kind === 'too-many') {
    throw new Error('too many');
  }
  return outcome.tree;
}

describe.runIf(gitAvailable())('restore', () => {
  afterEach(() => {
    for (const workspace of workspaces.splice(0)) {
      workspace.cleanup();
    }
  });

  it('brings back a.ts, b.ts and removes c.ts, and counts them', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    write(project, 'a.ts', 'a1');
    write(project, 'b.ts', 'b1');
    const tree = await snapshotTree(shadow);
    write(project, 'a.ts', 'a2');
    rmSync(join(project, 'b.ts'));
    write(project, 'c.ts', 'c1');
    const plan = await planRestore(shadow, config, tree);
    expect(plan.kind === 'ready' && plan.counts).toStrictEqual({ modified: 1, restored: 1, deleted: 1 });
    await applyRestore(shadow, config, { targetTree: tree, meta });
    expect(read(project, 'a.ts')).toBe('a1');
    expect(read(project, 'b.ts')).toBe('b1');
    expect(read(project, 'c.ts')).toBeUndefined();
  });

  it('keeps the files it replaces as a pre-restore snapshot', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'a1');
    const tree = await snapshotTree(shadow);
    write(workspace.project, 'a.ts', 'a2');
    await expect(applyRestore(shadow, config, { targetTree: tree, meta })).resolves.toBe(true);
    const chain = await readChain(shadow);
    expect(chain).toHaveLength(2);
    expect(chain.at(-1)?.message).toContain('"reason":"pre-restore"');
    // Restoring to where the files already are adds nothing.
    await expect(applyRestore(shadow, config, { targetTree: tree, meta })).resolves.toBe(true);
    await expect(readChain(shadow)).resolves.toHaveLength(3);
  });

  it('writes no pre-restore snapshot when the files equal the newest snapshot', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'a1');
    const tree = await snapshotTree(shadow);
    await expect(applyRestore(shadow, config, { targetTree: tree, meta })).resolves.toBe(false);
    await expect(readChain(shadow)).resolves.toHaveLength(1);
  });

  it('leaves ignored and untracked-and-excluded files alone and never cleans', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    write(project, '.gitignore', 'out.log\n');
    write(project, 'a.ts', 'a1');
    write(project, 'out.log', 'log1');
    const tree = await snapshotTree(shadow);
    write(project, 'a.ts', 'a2');
    write(project, 'out.log', 'log2');
    write(project, '.env', 'SECRET=1');
    await applyRestore(shadow, config, { targetTree: tree, meta });
    expect(read(project, 'a.ts')).toBe('a1');
    expect(read(project, 'out.log')).toBe('log2');
    expect(read(project, '.env')).toBe('SECRET=1');
  });

  it('does not touch the user repo, its branches or its index', async () => {
    const { workspace, shadow } = await setup();
    const { project } = workspace;
    userGit(project, 'init', '-q');
    write(project, 'a.ts', 'a1');
    userGit(project, 'add', 'a.ts');
    userGit(project, 'commit', '-q', '-m', 'first');
    userGit(project, 'switch', '-q', '-c', 'feature');
    write(project, 'a.ts', 'a2');
    const tree = await snapshotTree(shadow);
    write(project, 'a.ts', 'a3');
    const index = readFileSync(join(project, '.git', 'index')).toString('hex');
    const heads = userGit(project, 'branch', '--list', '-vv');
    await applyRestore(shadow, config, { targetTree: tree, meta });
    expect(read(project, 'a.ts')).toBe('a2');
    expect(readFileSync(join(project, '.git', 'index')).toString('hex')).toBe(index);
    expect(userGit(project, 'branch', '--list', '-vv')).toBe(heads);
    expect(userGit(project, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('feature');
    expect(userGit(project, 'stash', 'list')).toBe('');
  });

  it('shows the diff since a checkpoint', async () => {
    const { workspace, shadow } = await setup();
    write(workspace.project, 'a.ts', 'a1\n');
    const tree = await snapshotTree(shadow);
    write(workspace.project, 'a.ts', 'a1\nmore\n');
    await expect(diffSinceCheckpoint(shadow, config, tree)).resolves.toContain('a.ts');
  });
});
