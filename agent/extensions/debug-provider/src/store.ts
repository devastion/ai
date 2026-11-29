/* oxlint-disable unicorn/no-null -- readSync takes a null position to read from the current one */
/* oxlint-disable node/no-sync -- pi renders entries synchronously, so the preview is read with bounded sync calls */
import { closeSync, openSync, readSync } from 'node:fs';
import { lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';

export const DIR_MODE = 0o700;
export const FILE_MODE = 0o600;
export const PREVIEW_EVENTS = 50;

const DAY_MS = 86_400_000;
const NAME_MAX = 60;
const SESSION_DIR_PATTERN = /^[\w][\w.-]*$/u;
const READ_CHUNK = 65_536;
const READ_LIMIT = 4_194_304;
const NEWLINE = 10;

export type FileStat = {
  readonly isDirectory: () => boolean;
  readonly isSymbolicLink: () => boolean;
  readonly isFile: () => boolean;
  readonly mtimeMs: number;
  readonly size: number;
};

export type StoreFs = {
  readonly mkdir: (path: string, mode: number) => Promise<void>;
  readonly writeFile: (path: string, data: string, mode: number) => Promise<void>;
  readonly readdir: (path: string) => Promise<string[]>;
  readonly lstat: (path: string) => Promise<FileStat>;
  readonly rm: (path: string) => Promise<void>;
};

export const realFs: StoreFs = {
  mkdir: async (path, mode) => {
    await mkdir(path, { recursive: true, mode });
  },
  writeFile: async (path, data, mode) => {
    await writeFile(path, data, { mode });
  },
  readdir: async (path) => {
    const names = await readdir(path);
    return names;
  },
  lstat: async (path) => {
    const stat = await lstat(path);
    return stat;
  },
  rm: async (path) => {
    await rm(path, { recursive: true, force: true });
  },
};

/** A session id as a directory name: anything outside `[\w.-]` becomes `_`. */
export function sessionDirName(sessionId: string): string {
  const safe = sessionId.replaceAll(/[^\w.-]/gu, '_');
  return /^[\w]/u.test(safe) ? safe : `_${safe}`;
}

function slug(text: string): string {
  return text.replaceAll(/[^\w.-]+/gu, '_').slice(0, NAME_MAX);
}

export function captureFileName(n: number, provider: string, model: string): string {
  return `${n}-${slug(provider)}-${slug(model)}.jsonl`;
}

export function requestFileName(n: number): string {
  return `${n}-request.json`;
}

export type FileToWrite = { readonly path: string; readonly content: string };

/** Creates `dir` (mode 0700) and writes each file (mode 0600) with one `writeFile` call. */
export async function writeFiles(
  fs: StoreFs,
  dir: string,
  files: readonly FileToWrite[],
): Promise<void> {
  await fs.mkdir(dir, DIR_MODE);
  for (const file of files) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- at most two small writes, in order
    await fs.writeFile(file.path, file.content, FILE_MODE);
  }
}

export type PruneOptions = {
  readonly root: string;
  readonly currentSessionId: string;
  readonly retentionDays: number;
  readonly nowMs: number;
};

/**
 * Deletes this extension's session directories older than `retentionDays` under `root`.
 * Only directories with a sanitized session-id name are considered; symlinks, other files and
 * the current session's directory are left alone.
 */
export async function pruneSessions(fs: StoreFs, options: PruneOptions): Promise<void> {
  const { root, currentSessionId, retentionDays, nowMs } = options;
  let names: string[];
  try {
    names = await fs.readdir(root);
  } catch {
    // No directory yet: nothing to prune.
    return;
  }
  const current = sessionDirName(currentSessionId);
  const cutoff = nowMs - retentionDays * DAY_MS;
  await Promise.all(
    names
      .filter((name) => SESSION_DIR_PATTERN.test(name) && name !== current)
      .map(async (name) => {
        const path = join(root, name);
        try {
          const stat = await fs.lstat(path);
          if (stat.isSymbolicLink() || !stat.isDirectory() || stat.mtimeMs >= cutoff) {
            return;
          }
          await fs.rm(path);
        } catch {
          // Already gone or not removable: retention is best effort.
        }
      }),
  );
}

async function sessionSize(fs: StoreFs, dir: string): Promise<number> {
  const stat = await fs.lstat(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    return 0;
  }
  const names = await fs.readdir(dir);
  const sizes = await Promise.all(
    names.map(async (name) => {
      const file = await fs.lstat(join(dir, name));
      return file.isFile() ? file.size : 0;
    }),
  );
  return sizes.reduce((sum, size) => sum + size, 0);
}

/** Total size in bytes of the regular files in the session directories under `root`. */
export async function directorySize(fs: StoreFs, root: string): Promise<number> {
  let total = 0;
  let sessions: string[];
  try {
    sessions = await fs.readdir(root);
  } catch {
    return 0;
  }
  for (const session of sessions) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- a small tree, walked in order
      total += await sessionSize(fs, join(root, session));
    } catch {
      // Unreadable entries do not count.
    }
  }
  return total;
}

/** Reads at most the first `PREVIEW_EVENTS + 1` lines of a file with bounded synchronous reads. */
function readHeadLines(path: string): string[] | undefined {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch {
    return undefined;
  }
  try {
    const chunks: Buffer[] = [];
    let newlines = 0;
    let total = 0;
    const wanted = PREVIEW_EVENTS + 1;
    while (newlines < wanted && total < READ_LIMIT) {
      const chunk = Buffer.alloc(READ_CHUNK);
      const read = readSync(fd, chunk, 0, READ_CHUNK, null);
      if (read === 0) {
        break;
      }
      const used = chunk.subarray(0, read);
      chunks.push(used);
      total += read;
      for (const byte of used) {
        newlines += byte === NEWLINE ? 1 : 0;
      }
    }
    const lines = Buffer.concat(chunks).toString('utf8').split('\n');
    // The last piece is either empty (file ends in a newline) or an incomplete line.
    lines.pop();
    return lines.slice(0, wanted);
  } catch {
    return undefined;
  } finally {
    closeSync(fd);
  }
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

/**
 * The first events of a capture file (header skipped, footer ignored), or undefined when the file
 * cannot be read. Synchronous because pi renders entries synchronously.
 */
export function readPreview(path: string): unknown[] | undefined {
  const lines = readHeadLines(path);
  if (lines === undefined) {
    return undefined;
  }
  return lines
    .slice(1)
    .map((line) => parseLine(line))
    .filter((value) => isRecord(value) && 'ms' in value);
}

/** `readPreview` with one read per path. */
export function createPreviewCache(): (path: string) => unknown[] | undefined {
  const cache = new Map<string, unknown[] | undefined>();
  return (path) => {
    if (!cache.has(path)) {
      cache.set(path, readPreview(path));
    }
    return cache.get(path);
  };
}
