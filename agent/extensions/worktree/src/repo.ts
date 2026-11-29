import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import type { Config, LoadedConfig } from './config.ts';
import { listWorktrees, recordedBase, toplevel } from './git.ts';
import type { Exec } from './git.ts';
import { nameFromDir, worktreeRoot } from './names.ts';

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

export function bindExec(pi: ExtensionAPI): Exec {
  // oxlint-disable-next-line eslint/require-await -- returns the promise unchanged
  return async (command, args, options) => pi.exec(command, args, options);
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
  const root = worktreeRoot(first.path, loaded.config.root);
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

function createdBase(data: unknown, name: string): string | undefined {
  if (typeof data !== 'object' || data === null || !('name' in data) || !('base' in data)) {
    return undefined;
  }
  return data.name === name && typeof data.base === 'string' ? data.base : undefined;
}

/** Base from this session's `worktree:created` entry, else from the repo's git config. */
// oxlint-disable-next-line eslint/require-await -- the final return passes a promise through
export async function baseOf(
  env: Env,
  ctx: ExtensionCommandContext,
  repo: Repo,
  entry: Entry,
): Promise<string | undefined> {
  for (const item of ctx.sessionManager.getEntries().toReversed()) {
    if (item.type === 'custom' && item.customType === CREATED_ENTRY) {
      const base = createdBase(item.data, entry.name);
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
