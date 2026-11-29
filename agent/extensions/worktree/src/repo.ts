import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import type { Config, LoadedConfig } from './config.ts';
import { listWorktrees, recordedBase, toplevel } from './git.ts';
import type { Exec } from './git.ts';
import { expandRoot, nameFromDir, worktreeRoot } from './names.ts';

export const CREATED_ENTRY = 'worktree:created';

export type Deps = {
  readonly loadConfig: () => Promise<LoadedConfig>;
  readonly copyToClipboard: (text: string) => Promise<void>;
};

export type Env = {
  readonly pi: ExtensionAPI;
  readonly exec: Exec;
  readonly deps: Deps;
  /** Set from the ssh status channel. */
  ssh: boolean;
  /** The running command's abort signal, passed to every `pi.exec`. */
  signal: AbortSignal | undefined;
};

export type Entry = { readonly name: string; readonly dir: string; readonly branch: string };

export type Repo = {
  readonly main: string;
  readonly root: string;
  readonly config: Config;
  readonly entries: readonly Entry[];
  /** The worktree this session runs in, if any. */
  readonly current: Entry | undefined;
};

/** An expected stop: its message is shown to the user as is. */
export class RefusalError extends Error {
  public override readonly name = 'RefusalError';
}

export function refuse(message: string): never {
  throw new RefusalError(message);
}

export function bindExec(pi: ExtensionAPI, getSignal: () => AbortSignal | undefined): Exec {
  // oxlint-disable-next-line eslint/require-await -- returns the promise unchanged
  return async (command, args, options) => {
    const signal = options?.signal ?? getSignal();
    return pi.exec(command, args, signal === undefined ? options : { ...options, signal });
  };
}

/** `realpath` for a path that may not exist yet: resolves the nearest existing ancestor. */
async function realpathLoose(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error: unknown) {
    const parent = dirname(path);
    if (
      parent === path ||
      !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
    ) {
      throw error;
    }
    return join(await realpathLoose(parent), basename(path));
  }
}

// oxlint-disable-next-line eslint/require-await -- the final return passes a promise through
async function resolveRoot(main: string, configured: string): Promise<string> {
  if (configured === '') {
    return realpathLoose(worktreeRoot(main, ''));
  }
  const expanded = expandRoot(configured, homedir());
  if (expanded === undefined) {
    return refuse(`Config "root" must be an absolute path (or start with ~): ${configured}`);
  }
  return realpathLoose(expanded);
}

export async function loadRepo(env: Env, ctx: ExtensionCommandContext): Promise<Repo> {
  const top = await toplevel(env.exec, ctx.cwd);
  if (top === undefined) {
    return refuse('Not inside a git repository.');
  }
  const loaded = await env.deps.loadConfig();
  for (const warning of loaded.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
  const [first, ...rest] = await listWorktrees(env.exec, ctx.cwd);
  if (first === undefined) {
    return refuse('git reported no worktrees.');
  }
  const root = await resolveRoot(first.path, loaded.config.root);
  const entries = rest.flatMap((item): Entry[] => {
    const name = nameFromDir(root, item.path);
    return name === undefined || item.branch === undefined
      ? []
      : [{ name, dir: item.path, branch: item.branch }];
  });
  return {
    main: first.path,
    root,
    config: loaded.config,
    entries,
    current: entries.find((entry) => entry.dir === top),
  };
}

function isCreatedFor(data: object, entry: Entry): boolean {
  return (
    'name' in data &&
    data.name === entry.name &&
    'branch' in data &&
    data.branch === entry.branch &&
    'dir' in data &&
    data.dir === entry.dir
  );
}

function createdBase(data: unknown, entry: Entry): string | undefined {
  if (typeof data !== 'object' || data === null || !('base' in data)) {
    return undefined;
  }
  return isCreatedFor(data, entry) && typeof data.base === 'string' ? data.base : undefined;
}

/** Base from this session's `worktree:created` entry (same name, branch and dir), else from the repo's git config. */
// oxlint-disable-next-line eslint/require-await -- the final return passes a promise through
export async function baseOf(
  env: Env,
  ctx: ExtensionCommandContext,
  repo: Repo,
  entry: Entry,
): Promise<string | undefined> {
  for (const item of ctx.sessionManager.getEntries().toReversed()) {
    if (item.type === 'custom' && item.customType === CREATED_ENTRY) {
      const base = createdBase(item.data, entry);
      if (base !== undefined) {
        return base;
      }
    }
  }
  return recordedBase(env.exec, repo.main, entry.branch);
}

export function findEntry(repo: Repo, name: string): Entry {
  const entry = repo.entries.find((item) => item.name === name);
  return entry ?? refuse(`No worktree named "${name}".`);
}
