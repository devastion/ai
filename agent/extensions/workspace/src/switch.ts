import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, sep } from 'node:path';

import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { createSnapshot } from './snapshot.ts';
import { assertLocalWorkspace } from './ssh.ts';

async function sameDirectory(target: string, cwd: string): Promise<boolean> {
  const targetStat = await stat(target, { bigint: true });
  if (!targetStat.isDirectory()) {
    throw new Error(`Not a directory: ${target}`);
  }
  try {
    const current = await stat(cwd, { bigint: true });
    return targetStat.dev === current.dev && targetStat.ino === current.ino;
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ENOTDIR')
    ) {
      return false;
    }
    throw error;
  }
}

async function resolveTarget(args: string, cwd: string): Promise<string | undefined> {
  const input = args.trim();
  if (input === '') {
    throw new Error('Usage: /workspace <path>');
  }
  const expanded = input === '~' || input.startsWith('~/') ? homedir() + input.slice(1) : input;
  const target = await realpath(isAbsolute(expanded) ? expanded : cwd + sep + expanded);
  return (await sameDirectory(target, cwd)) ? undefined : target;
}

export async function switchWorkspace(
  pi: ExtensionAPI,
  args: string,
  ctx: ExtensionCommandContext,
): Promise<void> {
  const target = await resolveTarget(args, ctx.cwd);
  if (target === undefined) {
    return;
  }

  const before = await stat(target, { bigint: true });
  await ctx.waitForIdle();
  const after = await stat(target, { bigint: true });
  if (!after.isDirectory() || before.dev !== after.dev || before.ino !== after.ino) {
    throw new Error('Workspace directory changed while waiting; retry the command.');
  }
  const source = ctx.sessionManager;
  const sourcePath = source.getSessionFile();
  if (sourcePath === undefined) {
    throw new Error('/workspace requires a persistent session; restart without --no-session.');
  }
  assertLocalWorkspace(pi, source.getBranch());
  const copy = createSnapshot(source, sourcePath, target);

  let cancelled = false;
  try {
    ({ cancelled } = await ctx.switchSession(copy.path));
  } catch (error) {
    throw new Error(`Workspace switch failed; session copy kept at ${copy.path}.`, {
      cause: error,
    });
  } finally {
    copy.finish(cancelled);
  }
}
