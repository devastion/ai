import { lstat, mkdir, readdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const DAYS = 7;
const MS_PER_DAY = 86_400_000;
const MAX_AGE_MS = DAYS * MS_PER_DAY;

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
const MAX_ATTEMPTS = 100;

function safeName(name: string): string {
  const cleaned = name.replaceAll(/[^\w.-]/gu, '_');
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned;
}

/** True for a real directory (not a symlink) that this process owns. */
async function isOwnDirectory(path: string): Promise<boolean> {
  const info = await lstat(path).catch(() => ({ isDirectory: () => false, uid: -1 }));
  const uid = process.getuid?.();
  return info.isDirectory() && (uid === undefined || info.uid === uid);
}

async function ensureOwnDirectory(path: string): Promise<void> {
  await mkdir(path, { mode: DIR_MODE }).catch((error: unknown) => {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error;
    }
  });
  if (!(await isOwnDirectory(path))) {
    throw new Error(`${path} is not a directory owned by this user`);
  }
}

/** `<root>/<sessionId>/<toolCallId>.log` (output-filter spec §5). */
export function logPath(root: string, sessionId: string, toolCallId: string): string {
  return join(root, safeName(sessionId), `${safeName(toolCallId)}.log`);
}

/** Writes the original output into a private (0700) tree under `root` and returns the path used (a numeric suffix is added when the file exists). Throws when it cannot, so the caller keeps the output whole. */
export async function saveFull(root: string, path: string, content: string): Promise<string> {
  await ensureOwnDirectory(root);
  await ensureOwnDirectory(dirname(path));
  const base = path.endsWith('.log') ? path.slice(0, -'.log'.length) : path;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 0 ? path : `${base}-${String(attempt)}.log`;
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each retry depends on the previous failure
      await writeFile(candidate, content, { encoding: 'utf8', flag: 'wx', mode: FILE_MODE });
      return candidate;
    } catch (error: unknown) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
        throw error;
      }
    }
  }
  throw new Error(`${path} and its numbered variants already exist`);
}

async function removeOldLogs(dir: string, now: number): Promise<void> {
  if (!(await isOwnDirectory(dir))) {
    return;
  }
  const files = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const old: string[] = [];
  await Promise.all(
    files
      .filter((file) => file.isFile() && file.name.endsWith('.log'))
      .map(async (file) => {
        const path = join(dir, file.name);
        const info = await lstat(path).catch(() => ({ mtimeMs: now, isFile: () => false }));
        if (info.isFile() && now - info.mtimeMs > MAX_AGE_MS) {
          old.push(path);
        }
      }),
  );
  await Promise.all(
    old.map(async (path) => {
      await unlink(path).catch(() => false);
    }),
  );
  // Fails while the directory still holds files, which is the wanted outcome.
  await rmdir(dir).catch(() => false);
}

/** Deletes this extension's own `.log` files older than seven days (output-filter spec §5). */
export async function removeOldFiles(root: string, now: number): Promise<void> {
  if (!(await isOwnDirectory(root))) {
    return;
  }
  const sessions = await readdir(root, { withFileTypes: true }).catch(() => []);
  await Promise.all(
    sessions
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        await removeOldLogs(join(root, entry.name), now);
      }),
  );
}
