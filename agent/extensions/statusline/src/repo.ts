/* oxlint-disable typescript/prefer-readonly-parameter-types -- the store, throttle and watcher are mutable collaborators */
import { isAbsolute, resolve } from 'node:path';

import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';

import { GIT_TIMEOUT_MS, runGitRefresh } from './git.ts';
import type { ExecFn } from './git.ts';
import type { Store } from './store.ts';
import { Throttle } from './throttle.ts';
import { skillRoots } from './usage.ts';

export type Closable = { readonly close: () => void };

export type RepoDeps = {
  readonly exec: ExecFn;
  /** Calls `onChange` when `<gitDir>/HEAD` changes. */
  readonly watchHead: (gitDir: string, onChange: () => void) => Closable;
  readonly refreshMs: () => number;
  readonly onError: (error: unknown) => void;
};

/** Git state of the working directory: throttled refresh, `.git/HEAD` watcher, skill roots. */
export class Repo {
  /** Project skill directories; only the cwd counts until `setup` has found the repository root. */
  public roots: string[] = [];
  private readonly store: Store;
  private readonly deps: RepoDeps;
  private readonly throttle: Throttle;
  private cwd = '';
  private watcher: Closable | undefined;
  private notRepo = false;
  private stopped = false;

  public constructor(store: Store, deps: RepoDeps) {
    this.store = store;
    this.deps = deps;
    this.throttle = new Throttle(
      async () => {
        await this.refresh();
      },
      deps.refreshMs,
      deps.onError,
    );
  }

  /** Finds the git dir and the repository root, starts the watcher. Never throws. */
  public async setup(cwd: string): Promise<void> {
    this.cwd = cwd;
    this.roots = skillRoots(cwd, undefined, CONFIG_DIR_NAME);
    try {
      const result = await this.deps.exec('git', ['rev-parse', '--git-dir', '--show-toplevel'], {
        cwd,
        timeout: GIT_TIMEOUT_MS,
      });
      const [gitDir = '', top = ''] = result.stdout.split('\n').map((line) => line.trim());
      if (result.code === 0 && gitDir !== '') {
        this.roots = skillRoots(cwd, top === '' ? undefined : top, CONFIG_DIR_NAME);
        this.watch(isAbsolute(gitDir) ? gitDir : resolve(cwd, gitDir));
      }
    } catch {
      // No git binary: the git items stay hidden and nothing else depends on it.
    }
  }

  /** Throttled: runs at most once per window, once at its end when asked inside it. */
  public request(): void {
    this.throttle.request();
  }

  /** Session start, settle and HEAD changes: ignores the window. */
  public refreshNow(): void {
    this.throttle.now();
  }

  public stop(): void {
    this.stopped = true;
    this.throttle.cancel();
    this.watcher?.close();
    this.watcher = undefined;
  }

  private watch(gitDir: string): void {
    try {
      this.watcher = this.deps.watchHead(gitDir, () => {
        this.refreshNow();
      });
    } catch {
      // Watching can fail (limits, network drives); the other triggers still refresh.
    }
  }

  private async refresh(): Promise<void> {
    if (this.notRepo) {
      return;
    }
    const outcome = await runGitRefresh(this.deps.exec, this.cwd);
    if (this.stopped) {
      return;
    }
    if (outcome.kind === 'ok') {
      this.store.update({ git: outcome.info });
    } else if (outcome.kind === 'not-repo') {
      this.notRepo = true;
      this.store.update({ git: undefined });
    }
  }
}
