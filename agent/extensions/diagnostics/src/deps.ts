import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { agentConfigPath } from '@devastion/pi-lib/config';

import type { BinFs } from './resolve-bin.ts';
import type { RootFs } from './roots.ts';
import type { Clock } from './scheduler.ts';

/** Everything that touches the machine, injected so tests can fake it. */
export type Deps = {
  readonly clock: Clock;
  readonly rootFs: RootFs;
  readonly binFs: BinFs;
  readonly env: { readonly PATH?: string | undefined };
  readonly tmpDir: string;
  readonly globalConfigPath: string;
};

function readOrUndefined(path: string): string | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected RootFs contract is synchronous
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

function isExecutableFile(path: string): boolean {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected BinFs contract is synchronous
    accessSync(path, constants.X_OK);
    // oxlint-disable-next-line node/no-sync -- the injected BinFs contract is synchronous
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function canonicalPath(path: string): string | undefined {
  try {
    // oxlint-disable-next-line node/no-sync -- the injected BinFs contract is synchronous
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}

export function realDeps(): Deps {
  return {
    clock: {
      setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
      clearTimeout: (handle) => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the handle came from setTimeout above
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
      },
    },
    rootFs: {
      // oxlint-disable-next-line node/no-sync -- the injected RootFs contract is synchronous
      exists: (path) => existsSync(path),
      read: (path) => readOrUndefined(path),
    },
    binFs: {
      isExecutable: (path) => isExecutableFile(path),
      realpath: (path) => canonicalPath(path),
    },
    env: process.env,
    tmpDir: tmpdir(),
    globalConfigPath: agentConfigPath('diagnostics.json'),
  };
}
