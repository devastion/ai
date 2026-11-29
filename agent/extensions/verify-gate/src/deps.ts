import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';

import { agentConfigPath } from '@devastion/pi-lib/config';

import type { StatFn } from './changes.ts';
import type { DetectFs } from './detect.ts';

/** Everything that touches the machine, injected so tests can fake it. */
export type Deps = {
  readonly fs: DetectFs & { readonly isExecutable: (path: string) => boolean };
  readonly stat: StatFn;
  readonly env: { readonly PATH?: string | undefined };
  readonly tmpDir: string;
  readonly globalConfigPath: string;
  readonly writeLog: (path: string, content: string) => Promise<void>;
};

function readOrUndefined(path: string): string | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected DetectFs contract is synchronous
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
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

function statOrUndefined(path: string): ReturnType<StatFn> {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected StatFn contract is synchronous
    const { size, mtimeMs } = statSync(path);
    return { size, mtimeMs };
  } catch {
    return undefined;
  }
}

export function realDeps(): Deps {
  return {
    fs: {
      // oxlint-disable-next-line node/no-sync -- the injected DetectFs contract is synchronous
      exists: (path) => existsSync(path),
      read: (path) => readOrUndefined(path),
      isExecutable: (path) => isExecutableFile(path),
    },
    stat: (path) => statOrUndefined(path),
    env: process.env,
    tmpDir: tmpdir(),
    globalConfigPath: agentConfigPath('verify-gate.json'),
    writeLog: async (path, content) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    },
  };
}
