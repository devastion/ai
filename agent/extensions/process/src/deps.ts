import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

import { loadConfig } from './config.ts';
import type { LoadedConfig } from './config.ts';
import type { ProcessLike } from './lifecycle.ts';
import type { ManagerDeps } from './manager.ts';
import { tcpConnect } from './net.ts';

export const SHUTDOWN_GRACE_MS = 2000;

export type Deps = {
  readonly spawn: ManagerDeps['spawn'];
  readonly connect: ManagerDeps['connect'];
  readonly kill: ManagerDeps['kill'];
  readonly now: () => number;
  readonly env: NodeJS.ProcessEnv;
  readonly tmpDir: string;
  readonly loadConfig: () => Promise<LoadedConfig>;
  readonly proc: ProcessLike;
  readonly shutdownGraceMs: number;
};

export function realDeps(): Deps {
  return {
    spawn: (command, args, options) =>
      spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] }),
    connect: tcpConnect,
    kill: (pid, signal) => {
      process.kill(pid, signal);
    },
    now: () => Date.now(),
    env: process.env,
    tmpDir: tmpdir(),
    loadConfig: async () => {
      const loaded = await loadConfig();
      return loaded;
    },
    proc: process,
    shutdownGraceMs: SHUTDOWN_GRACE_MS,
  };
}
