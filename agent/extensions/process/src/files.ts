import type { Dirent, Stats } from 'node:fs';
import { lstat, mkdir, readdir, rmdir, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const DIR_NAME = 'pi-process';
export const DIR_MODE = 0o700;
export const FILE_MODE = 0o600;
const DAYS = 7;
const MS_PER_DAY = 86_400_000;
const MAX_AGE_MS = DAYS * MS_PER_DAY;

/** `<tmpdir>/pi-process/<session>`; the session id is made safe for a file name. */
export function sessionLogDir(tmpDir: string, sessionId: string): string {
  const cleaned = sessionId.replaceAll(/[^\w.-]/gu, '_');
  const safe = cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned;
  return join(tmpDir, DIR_NAME, safe);
}

/** `<root>/<name>-<startTime>.log` */
export function logFileName(name: string, startTime: number): string {
  return `${name}-${String(startTime)}.log`;
}

async function lstatOrUndefined(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch {
    return undefined;
  }
}

const MODE_BITS = 0o1000;

/** A real directory (not a symlink) owned by this user, with mode 0700. */
async function isPrivateDirectory(path: string): Promise<boolean> {
  const info = await lstatOrUndefined(path);
  const uid = process.getuid?.();
  return (
    info?.isDirectory() === true &&
    (uid === undefined || info.uid === uid) &&
    info.mode % MODE_BITS === DIR_MODE
  );
}

async function ensurePrivateDirectory(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: DIR_MODE });
  if (!(await isPrivateDirectory(dir))) {
    throw new Error(`${dir} is not a directory owned by this user with mode 0700`);
  }
}

/**
 * Creates `dir` (mode 0700) under its parent, normally `<tmpdir>/pi-process`, and refuses to use
 * either when it is not a real directory this user owns with mode 0700: the system temp
 * directory is shared, so another user could have planted them.
 */
export async function ensureLogDir(dir: string): Promise<void> {
  await ensurePrivateDirectory(dirname(dir));
  await ensurePrivateDirectory(dir);
}

async function readEntries(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function attempt(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch {
    // best effort: a file that vanished or a directory that is not empty is fine
  }
}

async function removeOldLogs(dir: string, now: number): Promise<void> {
  const entries = await readEntries(dir);
  await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.log'))
      .map(async (entry) => {
        const path = join(dir, entry.name);
        const info = await lstatOrUndefined(path);
        if (info?.isFile() === true && now - info.mtimeMs > MAX_AGE_MS) {
          await attempt(async () => {
            await unlink(path);
          });
        }
      }),
  );
  // Fails while the directory still holds files, which is the wanted outcome.
  await attempt(async () => {
    await rmdir(dir);
  });
}

/**
 * Deletes this extension's `.log` files older than seven days under `root`
 * (`<tmpdir>/pi-process`). It uses `lstat`, so a symlink is never followed or deleted.
 */
export async function removeOldLogDirs(root: string, now: number): Promise<void> {
  if (!(await isPrivateDirectory(root))) {
    return;
  }
  const sessions = await readEntries(root);
  await Promise.all(
    sessions
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        await removeOldLogs(join(root, entry.name), now);
      }),
  );
}

/** Cleans this extension's old files under `<tmpDir>/pi-process`. */
export async function cleanOldLogs(tmpDir: string, now: number): Promise<void> {
  await removeOldLogDirs(join(tmpDir, DIR_NAME), now);
}
