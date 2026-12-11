import { access } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExecOptions, ExecResult } from '@earendil-works/pi-coding-agent';

const REFRESH_INTERVAL_MS = 2000;
const GIT_TIMEOUT_MS = 5000;
const GIT_ARGS = [
  '--no-pager',
  '--no-optional-locks',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.quotePath=false',
];

export type Exec = (
  command: string,
  args: Array<string>,
  options?: ExecOptions,
) => Promise<ExecResult>;

export interface DirtyCounts {
  staged: number;
  modified: number;
  untracked: number;
}

export type GitOperation =
  | 'rebase'
  | 'merge'
  | 'cherry-pick'
  | 'revert'
  | 'bisect';

export interface RepoState {
  root: string;
  dirty: DirtyCounts;
  operation: GitOperation | undefined;
}

const OPERATION_MARKERS: ReadonlyArray<readonly [string, GitOperation]> = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
];

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readOperation(
  gitDir: string,
): Promise<GitOperation | undefined> {
  for (const [marker, operation] of OPERATION_MARKERS) {
    if (await exists(join(gitDir, marker))) {
      return operation;
    }
  }
  return undefined;
}

function carriesOriginalPath(staged: string, unstaged: string): boolean {
  return [staged, unstaged].some((code) => code === 'R' || code === 'C');
}

export function parseDirtyCounts(output: string): DirtyCounts {
  const counts: DirtyCounts = { staged: 0, modified: 0, untracked: 0 };
  const entries = output.split('\0');
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? '';
    if (entry.length < 3) {
      continue;
    }
    const staged = entry.charAt(0);
    const unstaged = entry.charAt(1);
    if (staged === '?' && unstaged === '?') {
      counts.untracked++;
      continue;
    }
    if (staged === '!') {
      continue;
    }
    if (staged !== ' ') {
      counts.staged++;
    }
    if (unstaged !== ' ') {
      counts.modified++;
    }
    if (carriesOriginalPath(staged, unstaged)) {
      index++;
    }
  }
  return counts;
}

function sameState(
  left: RepoState | undefined,
  right: RepoState | undefined,
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return (
    left.root === right.root &&
    left.operation === right.operation &&
    left.dirty.staged === right.dirty.staged &&
    left.dirty.modified === right.dirty.modified &&
    left.dirty.untracked === right.dirty.untracked
  );
}

async function readRepo(
  exec: Exec,
  cwd: string,
  signal: AbortSignal,
): Promise<RepoState | undefined> {
  const options = { cwd, signal, timeout: GIT_TIMEOUT_MS };
  try {
    const root = await exec(
      'git',
      [...GIT_ARGS, 'rev-parse', '--show-toplevel', '--absolute-git-dir'],
      options,
    );
    if (root.code !== 0) {
      return undefined;
    }
    const status = await exec(
      'git',
      [...GIT_ARGS, 'status', '--porcelain=v1', '-z'],
      options,
    );
    if (status.code !== 0) {
      return undefined;
    }
    const [toplevel = '', gitDir = ''] = root.stdout.trim().split('\n');
    return {
      root: toplevel,
      dirty: parseDirtyCounts(status.stdout),
      operation: await readOperation(gitDir),
    };
  } catch {
    return undefined;
  }
}

export class RepoTracker {
  readonly #exec: Exec;
  readonly #cwd: () => string;
  readonly #onChange: () => void;
  readonly #abort = new AbortController();
  #state: RepoState | undefined;
  #lastRun = 0;
  #running = false;
  #queued = false;
  #timer: NodeJS.Timeout | undefined;

  public constructor(exec: Exec, cwd: () => string, onChange: () => void) {
    this.#exec = exec;
    this.#cwd = cwd;
    this.#onChange = onChange;
  }

  public get state(): RepoState | undefined {
    return this.#state;
  }

  public request(): void {
    if (this.#abort.signal.aborted) {
      return;
    }
    if (this.#running) {
      this.#queued = true;
      return;
    }
    if (this.#timer) {
      return;
    }
    const wait = Math.max(0, this.#lastRun + REFRESH_INTERVAL_MS - Date.now());
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#run();
    }, wait);
    this.#timer.unref();
  }

  public dispose(): void {
    this.#abort.abort();
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  async #run(): Promise<void> {
    this.#running = true;
    const next = await readRepo(this.#exec, this.#cwd(), this.#abort.signal);
    this.#running = false;
    this.#lastRun = Date.now();
    if (this.#abort.signal.aborted) {
      return;
    }
    if (!sameState(this.#state, next)) {
      this.#state = next;
      this.#onChange();
    }
    if (this.#queued) {
      this.#queued = false;
      this.request();
    }
  }
}
