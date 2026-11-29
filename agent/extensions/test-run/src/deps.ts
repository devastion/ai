import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, rmdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { agentConfigPath, isMissingFile } from '@devastion/pi-lib/config';

import type { DetectFs } from './detect.ts';

export type ReportFile = { readonly path: string; readonly mtimeMs: number };

/** Everything that touches the machine, injected so tests can fake it. */
export type Deps = {
  readonly fs: DetectFs & { readonly isExecutable: (path: string) => boolean };
  readonly env: { readonly PATH?: string | undefined };
  readonly tmpDir: string;
  readonly globalConfigPath: string;
  readonly now: () => number;
  readonly randomId: () => string;
  /** Creates the report's directory and deletes any file already at `path`. */
  readonly prepareReport: (path: string) => Promise<void>;
  /** The report's text; `undefined` when there is no such file. */
  readonly readReport: (path: string) => Promise<string | undefined>;
  /** Every file under `dir`, recursively; empty when `dir` does not exist. */
  readonly listReports: (dir: string) => Promise<ReportFile[]>;
  readonly removeReport: (path: string) => Promise<void>;
};

const RANDOM_BYTES = 4;

function readOrUndefined(path: string): string | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected DetectFs contract is synchronous
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

function isDirectory(path: string): boolean {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected DetectFs contract is synchronous
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isExecutableFile(path: string): boolean {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected contract is synchronous
    accessSync(path, constants.X_OK);
    // oxlint-disable-next-line node/no-sync -- the injected contract is synchronous
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

async function listFiles(dir: string): Promise<ReportFile[]> {
  let entries;
  try {
    entries = await readdir(dir, { recursive: true, withFileTypes: true });
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return [];
    }
    throw error;
  }
  const files = entries.filter((entry) => entry.isFile());
  return Promise.all(
    files.map(async (entry) => {
      const path = join(entry.parentPath, entry.name);
      const info = await stat(path);
      return { path, mtimeMs: info.mtimeMs };
    }),
  );
}

async function readOrMissing(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
}

export function realDeps(): Deps {
  return {
    fs: {
      // oxlint-disable-next-line node/no-sync -- the injected DetectFs contract is synchronous
      exists: (path) => existsSync(path),
      read: (path) => readOrUndefined(path),
      isDirectory: (path) => isDirectory(path),
      isExecutable: (path) => isExecutableFile(path),
    },
    env: process.env,
    tmpDir: tmpdir(),
    globalConfigPath: agentConfigPath('test-run.json'),
    now: () => Date.now(),
    randomId: () => randomBytes(RANDOM_BYTES).toString('hex'),
    prepareReport: async (path) => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await rm(path, { force: true });
    },
    readReport: async (path) => {
      const text = await readOrMissing(path);
      return text;
    },
    listReports: async (dir) => {
      const files = await listFiles(dir);
      return files;
    },
    removeReport: async (path) => {
      await rm(path, { force: true });
      try {
        // A session directory that is now empty goes too.
        await rmdir(dirname(path));
      } catch {
        // not empty: other reports of the session stay
      }
    },
  };
}
