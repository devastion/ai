import { basename, dirname } from 'node:path';
import { RepoCache, operation, taskBase, taskState } from '@devastion/git';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

export const GIT_REPO_CHANGED = 'git:repo-changed';
export const GIT_STATUS = 'git:status';

export interface GitRepoChanged {
  root: string;
  tool: string;
  action: string | undefined;
}

export interface GitStatusEvent {
  root: string;
  branch: string | undefined;
  dirty: boolean;
  ahead: number;
  behind: number;
  operation: string | undefined;
  task: string | undefined;
}

export function isGitStatusEvent(value: unknown): value is GitStatusEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'root' in value &&
    typeof value.root === 'string' &&
    'ahead' in value &&
    typeof value.ahead === 'number' &&
    'behind' in value &&
    typeof value.behind === 'number'
  );
}

export interface Publisher {
  changed(root: string, tool: string, action: string | undefined): void;
  refresh(cwd: string): Promise<void>;
  invalidate(root?: string): void;
}

export function createPublisher(pi: ExtensionAPI): Publisher {
  const cache = new RepoCache();
  let last = '';

  async function refresh(cwd: string): Promise<void> {
    const cached = await cache.status(cwd);
    if (cached === undefined || !cached.status.ok) {
      return;
    }
    const value = cached.status.value;
    const dirty =
      value.staged.length +
        value.unstaged.length +
        value.untracked.length +
        value.conflicted.length >
      0;
    const branch = value.branch;
    const base =
      cached.info.linked && branch !== undefined
        ? await taskBase(dirname(cached.info.commonDir), branch)
        : undefined;
    const task =
      base === undefined || branch === undefined
        ? undefined
        : await taskState(
            dirname(cached.info.commonDir),
            cached.info.toplevel,
            branch,
            base,
          );
    const event: GitStatusEvent = {
      root: cached.info.toplevel,
      branch,
      dirty,
      ahead: task?.ahead ?? value.ahead,
      behind: task?.behind ?? value.behind,
      operation: task?.operation ?? (await operation(cached.info.toplevel)),
      task: task === undefined ? undefined : basename(cached.info.toplevel),
    };
    const key = JSON.stringify(event);
    if (key !== last) {
      last = key;
      pi.events.emit(GIT_STATUS, event);
    }
  }

  return {
    changed(root, tool, action) {
      cache.invalidate(root);
      const event: GitRepoChanged = { root, tool, action };
      pi.events.emit(GIT_REPO_CHANGED, event);
    },
    refresh,
    invalidate(root) {
      cache.invalidate(root);
    },
  };
}
