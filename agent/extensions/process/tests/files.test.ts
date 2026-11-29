import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanOldLogs, ensureLogDir, sessionLogDir } from '../src/files.ts';

/* AC12: logs older than 7 days are removed with lstat; a symlink is never followed. */

const DAY_MS = 86_400_000;
const dirs: string[] = [];

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'process-files-'));
  dirs.push(dir);
  return dir;
}

async function age(path: string, days: number): Promise<void> {
  const when = new Date(Date.now() - days * DAY_MS);
  await utimes(path, when, when);
}

describe('cleanOldLogs', () => {
  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- few directories, sequential is fine
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('deletes old logs, keeps new ones and removes emptied directories', async () => {
    const tmp = await temp();
    const old = join(tmp, 'pi-process', 'old-session');
    const fresh = join(tmp, 'pi-process', 'new-session');
    await mkdir(old, { recursive: true });
    await mkdir(fresh, { recursive: true });
    await chmod(join(tmp, 'pi-process'), 0o700);
    await writeFile(join(old, 'a-1.log'), 'x');
    await writeFile(join(fresh, 'b-1.log'), 'y');
    await writeFile(join(fresh, 'c-1.log'), 'z');
    await age(join(old, 'a-1.log'), 8);
    await age(join(fresh, 'b-1.log'), 6);
    await age(join(fresh, 'c-1.log'), 9);
    await cleanOldLogs(tmp, Date.now());
    await expect(readdir(join(tmp, 'pi-process'))).resolves.toStrictEqual(['new-session']);
    await expect(readdir(fresh)).resolves.toStrictEqual(['b-1.log']);
  });

  it('does not follow a symlinked session directory or delete a symlinked log', async () => {
    const tmp = await temp();
    const outside = await temp();
    await writeFile(join(outside, 'victim.log'), 'keep');
    await age(join(outside, 'victim.log'), 30);
    const root = join(tmp, 'pi-process');
    await mkdir(join(root, 'real'), { recursive: true });
    await chmod(root, 0o700);
    await symlink(outside, join(root, 'link'));
    await symlink(join(outside, 'victim.log'), join(root, 'real', 'l.log'));
    await cleanOldLogs(tmp, Date.now());
    await expect(readdir(outside)).resolves.toStrictEqual(['victim.log']);
    await expect(readdir(join(root, 'real'))).resolves.toStrictEqual(['l.log']);
  });

  it('does nothing when the root is a symlink', async () => {
    const tmp = await temp();
    const outside = await temp();
    await mkdir(join(outside, 's'));
    await writeFile(join(outside, 's', 'v.log'), 'keep');
    await age(join(outside, 's', 'v.log'), 30);
    await symlink(outside, join(tmp, 'pi-process'));
    await cleanOldLogs(tmp, Date.now());
    await expect(readdir(join(outside, 's'))).resolves.toStrictEqual(['v.log']);
  });
});

describe('sessionLogDir', () => {
  it('makes the session id safe for a file name', () => {
    expect(sessionLogDir('/t', 'a/b..c')).toBe('/t/pi-process/a_b..c');
    expect(sessionLogDir('/t', '..')).toBe('/t/pi-process/_');
  });
});

describe('ensureLogDir', () => {
  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- few directories, sequential is fine
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('creates pi-process and the session directory with mode 0700', async () => {
    const tmp = await temp();
    const dir = sessionLogDir(tmp, 's');
    await ensureLogDir(dir);
    const modes = [await stat(join(tmp, 'pi-process')), await stat(dir)].map((info) => info.mode % 0o1000);
    expect(modes).toStrictEqual([0o700, 0o700]);
  });

  it('refuses a pi-process directory that is not mode 0700', async () => {
    const tmp = await temp();
    await mkdir(join(tmp, 'pi-process'));
    await chmod(join(tmp, 'pi-process'), 0o755);
    await expect(ensureLogDir(sessionLogDir(tmp, 's'))).rejects.toThrow('mode 0700');
  });

  it('refuses a symlinked pi-process directory', async () => {
    const tmp = await temp();
    const outside = await temp();
    await symlink(outside, join(tmp, 'pi-process'));
    await expect(ensureLogDir(sessionLogDir(tmp, 's'))).rejects.toThrow('not a directory');
    await expect(readdir(outside)).resolves.toStrictEqual([]);
  });
});
