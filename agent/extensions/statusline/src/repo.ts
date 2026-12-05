import { isAbsolute, resolve } from 'node:path';

import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';

import { GIT_TIMEOUT_MS, isNotRepo, runGitRefresh } from './git.ts';
import type { ExecFn, GitOutcome } from './git.ts';
import type { Store } from './store.ts';
import { Throttle } from './throttle.ts';
import { skillRoots } from './usage.ts';

export type Closable = { readonly close: () => void };

export type RepoDeps = {
  readonly exec: ExecFn;
  /** Calls `onChange` when `<gitDir>/HEAD` changes. */
  readonly watchHead: (gitDir: string, onChange: () => void) => Closable;
  readonly gitDirIdentity: (gitDir: string) => Promise<string | undefined>;
  readonly onRootsChange: () => void;
  readonly refreshMs: () => number;
  readonly onError: (error: unknown) => void;
};

type Location = { dir: string; top: string; identity: string | undefined };
type Discovery = { kind: 'found'; location: Location } | { kind: 'not-repo' } | { kind: 'failed' };

function continuity(
  previous: Location | undefined,
  next: Location,
): 'same' | 'different' | 'unknown' {
  if (previous?.dir !== next.dir || previous.top !== next.top) {
    return 'different';
  }
  if (previous.identity === undefined || next.identity === undefined) {
    return 'unknown';
  }
  return previous.identity === next.identity ? 'same' : 'different';
}

/** Git state of the working directory: throttled refresh, `.git/HEAD` watcher, skill roots. */
export class Repo {
  public roots: string[] = [];
  private readonly store: Store;
  private readonly deps: RepoDeps;
  private readonly throttle: Throttle;
  private cwd = '';
  private watcher: Closable | undefined;
  private location: Location | undefined;
  private inFlight: Promise<void> | undefined;
  private discovering = false;
  private reuseComponents = false;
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
      (error) => {
        if (!this.stopped) {
          deps.onError(error);
        }
      },
    );
  }

  /** The controller serializes setup calls. Each is followed by a forced refresh. */
  public async setup(cwd: string): Promise<void> {
    this.discovering = true;
    this.throttle.cancel();
    try {
      await this.inFlight;
      if (!this.stopped) {
        this.applyDiscovery(cwd, await this.discover(cwd));
      }
    } finally {
      this.discovering = false;
    }
  }

  private async discover(cwd: string): Promise<Discovery> {
    try {
      const result = await this.deps.exec('git', ['rev-parse', '--git-dir', '--show-toplevel'], {
        cwd,
        timeout: GIT_TIMEOUT_MS,
      });
      const [dir = '', top = ''] = result.stdout.split('\n').map((line) => line.trim());
      if (result.code === 0 && dir !== '' && top !== '') {
        const absoluteDir = isAbsolute(dir) ? dir : resolve(cwd, dir);
        const identity = await this.deps.gitDirIdentity(absoluteDir);
        return { kind: 'found', location: { dir: absoluteDir, top, identity } };
      }
      if (isNotRepo(result)) {
        return { kind: 'not-repo' };
      }
    } catch {
      // A transient discovery failure must not discard the existing location or snapshot.
    }
    return { kind: 'failed' };
  }

  private applyDiscovery(cwd: string, discovery: Discovery): void {
    if (this.stopped) {
      return;
    }
    this.cwd = cwd;
    this.notRepo = false;
    if (discovery.kind === 'failed') {
      if (this.location === undefined) {
        this.roots = skillRoots(cwd, undefined, CONFIG_DIR_NAME);
      }
      this.reuseComponents = false;
      return;
    }
    if (discovery.kind === 'not-repo') {
      this.clearLocation();
      // Run status once after discovery; it may disagree if the directory just changed.
      this.notRepo = false;
      return;
    }
    this.replaceLocation(discovery.location);
  }

  private replaceLocation(location: Location): void {
    const relationship = continuity(this.location, location);
    this.reuseComponents &&= relationship === 'same';
    this.location = location;
    this.roots = skillRoots(this.cwd, location.top, CONFIG_DIR_NAME);
    this.closeWatcher();
    this.watch(location.dir);
    if (relationship === 'different') {
      this.store.update({ git: undefined });
    }
  }

  private clearLocation(): void {
    this.notRepo = true;
    this.reuseComponents = false;
    this.location = undefined;
    this.roots = skillRoots(this.cwd, undefined, CONFIG_DIR_NAME);
    this.closeWatcher();
    this.store.update({ git: undefined });
  }

  private canRefresh(): boolean {
    return !this.stopped && !this.discovering;
  }

  /** Throttled: runs at most once per window, once at its end when asked inside it. */
  public request(): void {
    if (this.canRefresh()) {
      this.throttle.request();
    }
  }

  /** Session start, settle and HEAD changes: ignores the window. */
  public refreshNow(): void {
    if (this.canRefresh()) {
      this.throttle.now();
    }
  }

  public stop(): void {
    this.stopped = true;
    this.throttle.cancel();
    this.closeWatcher();
  }

  private closeWatcher(): void {
    const { watcher } = this;
    this.watcher = undefined;
    watcher?.close();
  }

  private watch(gitDir: string): void {
    try {
      const watcher = this.deps.watchHead(gitDir, () => {
        if (this.watcher !== undefined && this.watcher === watcher) {
          this.refreshNow();
        }
      });
      this.watcher = watcher;
    } catch {
      // Watching can fail (limits, network drives); the other triggers still refresh.
    }
  }

  private async refresh(): Promise<void> {
    if (!this.canRefresh() || this.notRepo) {
      return;
    }
    this.inFlight = this.readStatus();
    try {
      await this.inFlight;
    } finally {
      this.inFlight = undefined;
    }
  }

  private async readStatus(): Promise<void> {
    const previous = this.reuseComponents ? this.store.state.git : undefined;
    const outcome = await runGitRefresh(this.deps.exec, this.cwd, previous);
    if (outcome.kind === 'ok' && this.location === undefined && this.canRefresh()) {
      // Git may have been initialized after discovery but before status. Finish within this refresh.
      const discovery = await this.discover(this.cwd);
      if (discovery.kind === 'not-repo') {
        this.applyStatus(discovery);
        return;
      }
      this.applyDiscovery(this.cwd, discovery);
      this.applyStatus(outcome, discovery.kind === 'found');
      return;
    }
    this.applyStatus(outcome);
  }

  private applyStatus(outcome: GitOutcome, recoveredRoots = false): void {
    if (this.stopped) {
      return;
    }
    if (outcome.kind === 'ok') {
      this.reuseComponents = this.location !== undefined;
      this.store.update({ git: outcome.info });
    } else if (outcome.kind === 'not-repo') {
      this.clearLocation();
    }
    if (recoveredRoots || outcome.kind === 'not-repo') {
      this.deps.onRootsChange();
    }
  }
}
