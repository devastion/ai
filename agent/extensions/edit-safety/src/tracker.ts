import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';

import { toolPath } from '@devastion/pi-lib';

import type { FileState } from './decide.ts';

export type Stat = { readonly mtimeMs: number; readonly size: number; readonly isFile: boolean };

/** The file system the tracker uses; tests pass the real one on temp files or a fake. */
export type TrackerFs = {
  stat: (path: string) => Stat | undefined;
  read: (path: string) => Uint8Array | undefined;
  realpath: (path: string) => string | undefined;
};

export type Source = 'read' | 'self' | 'bash';

export type DiskState = { readonly hash: string; readonly mtimeMs: number; readonly size: number };

export type Entry = {
  readonly state: DiskState;
  readonly source: Source;
  /** Set when the agent's own `bash` changed the file; `state` keeps the old state. */
  readonly bashState: DiskState | undefined;
  readonly bashCommand: string;
  readonly recordedAt: number;
};

export type Inspection = {
  readonly state: FileState;
  readonly recordedAt: number;
  readonly bashCommand: string;
};

export type TrackerOptions = {
  readonly maxFiles: number;
  readonly maxBytes: number;
  readonly now?: () => number;
};

export type Tracker = {
  /** Absolute real path, or `undefined` when the file does not exist. */
  resolvePath: (cwd: string, path: string) => string | undefined;
  /** Records the file's disk state. Too-big or unreadable files are dropped from the map. */
  record: (path: string, source: 'read' | 'self') => void;
  /**
   * Re-hashes the files that matched their state when the call began and now differ; marks them
   * `bash`. A file that already differed at the start stays an outside change.
   */
  /** Call when a `bash` call starts: notes which tracked files still match their state. */
  beginBash: (callId: string) => void;
  afterBash: (callId: string, command: string) => void;
  inspect: (path: string) => Inspection;
  size: () => number;
  has: (path: string) => boolean;
};

function statOrUndefined(path: string): Stat | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected TrackerFs contract is synchronous
    const stats = statSync(path);
    return { mtimeMs: stats.mtimeMs, size: stats.size, isFile: stats.isFile() };
  } catch {
    return undefined;
  }
}

function readOrUndefined(path: string): Uint8Array | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected TrackerFs contract is synchronous
    return readFileSync(path);
  } catch {
    return undefined;
  }
}

function realpathOrUndefined(path: string): string | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected TrackerFs contract is synchronous
    return realpathSync(path);
  } catch {
    return undefined;
  }
}

export const realFs: TrackerFs = {
  stat: (path) => statOrUndefined(path),
  read: (path) => readOrUndefined(path),
  realpath: (path) => realpathOrUndefined(path),
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function takeSnapshot(fs: TrackerFs, maxBytes: number, path: string): DiskState | undefined {
  const stat = fs.stat(path);
  if (stat === undefined || !stat.isFile || stat.size > maxBytes) {
    return undefined;
  }
  const bytes = fs.read(path);
  // The file can grow between the stat and the read.
  return bytes === undefined || bytes.length > maxBytes
    ? undefined
    : { hash: sha256(bytes), mtimeMs: stat.mtimeMs, size: stat.size };
}

/** The entry after a `bash` call that may have changed the file, or `undefined` to keep it. */
function afterBashEntry(entry: Entry, current: DiskState, command: string): Entry {
  const last = entry.bashState ?? entry.state;
  if (current.hash === last.hash) {
    // Touched only: remember the new stat so the file is not re-hashed again.
    return entry.bashState === undefined
      ? { ...entry, state: current }
      : { ...entry, bashState: current };
  }
  if (current.hash === entry.state.hash) {
    // Changed back to what the agent saw.
    return { ...entry, source: 'read', bashState: undefined, state: current };
  }
  return { ...entry, source: 'bash', bashState: current, bashCommand: command };
}

function statDiffers(stat: Stat | undefined, entry: Entry): boolean {
  const last = entry.bashState ?? entry.state;
  return stat !== undefined && (stat.mtimeMs !== last.mtimeMs || stat.size !== last.size);
}

/** True when the file on disk is the one recorded; compares stat first and hashes only if it differs. */
function stillMatches(
  fs: TrackerFs,
  snapshot: (path: string) => DiskState | undefined,
  path: string,
  entry: Entry,
): boolean {
  if (!statDiffers(fs.stat(path), entry)) {
    return true;
  }
  return snapshot(path)?.hash === (entry.bashState ?? entry.state).hash;
}

export function createTracker(fs: TrackerFs, options: TrackerOptions): Tracker {
  const now = options.now ?? Date.now;
  // A Map keeps insertion order: the first key is the least recently used.
  const entries = new Map<string, Entry>();
  // Per running bash call: the files that matched their recorded state when it started.
  const cleanAtStart = new Map<string, Set<string>>();

  function snapshot(path: string): DiskState | undefined {
    return takeSnapshot(fs, options.maxBytes, path);
  }

  function put(path: string, entry: Entry): void {
    entries.delete(path);
    entries.set(path, entry);
    while (entries.size > options.maxFiles) {
      const oldest = entries.keys().next();
      if (oldest.done === true) {
        break;
      }
      entries.delete(oldest.value);
    }
  }

  function record(path: string, source: 'read' | 'self'): void {
    const state = snapshot(path);
    if (state === undefined) {
      entries.delete(path);
      return;
    }
    put(path, { state, source, bashState: undefined, bashCommand: '', recordedAt: now() });
  }

  function beginBash(callId: string): void {
    const clean = new Set<string>();
    for (const [path, entry] of entries) {
      if (stillMatches(fs, snapshot, path, entry)) {
        clean.add(path);
      }
    }
    cleanAtStart.set(callId, clean);
  }

  function afterBash(callId: string, command: string): void {
    const clean = cleanAtStart.get(callId);
    cleanAtStart.delete(callId);
    for (const path of clean ?? []) {
      const entry = entries.get(path);
      if (entry !== undefined && statDiffers(fs.stat(path), entry)) {
        // Too big or unreadable now: the entry stays and the next check sees it as changed.
        const current = snapshot(path);
        if (current !== undefined) {
          entries.set(path, afterBashEntry(entry, current, command));
        }
      }
    }
  }

  function inspect(path: string): Inspection {
    const entry = entries.get(path);
    if (entry === undefined) {
      return { state: 'untracked', recordedAt: 0, bashCommand: '' };
    }
    const base = { recordedAt: entry.recordedAt, bashCommand: entry.bashCommand };
    const current = snapshot(path);
    if (current === undefined) {
      return { ...base, state: 'outside' };
    }
    entries.delete(path);
    entries.set(path, entry);
    if (current.hash === entry.state.hash) {
      return { ...base, state: 'unchanged' };
    }
    if (entry.bashState !== undefined && current.hash === entry.bashState.hash) {
      return { ...base, state: 'bash' };
    }
    return { ...base, state: 'outside' };
  }

  return {
    resolvePath: (cwd, path) => fs.realpath(toolPath(path, cwd)),
    record,
    beginBash,
    afterBash,
    inspect,
    size: () => entries.size,
    has: (path) => entries.has(path),
  };
}
