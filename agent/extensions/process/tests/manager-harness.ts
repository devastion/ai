import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { DEFAULT_CONFIG } from '../src/config.ts';
import type { Config } from '../src/config.ts';
import { ProcessManager } from '../src/manager.ts';
import type { ExitInfo } from '../src/manager.ts';
import { tcpConnect } from '../src/net.ts';

const NODE = JSON.stringify(process.execPath);

/** A shell command that runs `script` with node. The script must not contain single quotes. */
export function node(script: string): string {
  return `${NODE} -e '${script}'`;
}

export const IDLE = 'setInterval(() => {}, 1000)';

export type Harness = {
  readonly dir: string;
  readonly manager: ProcessManager;
  readonly exits: ExitInfo[];
  /** How many times `onChange` ran. */
  readonly changes: () => number;
};

let current: Harness | undefined;

/** A manager that spawns real processes in a fresh temp directory. Call `cleanup` after each test. */
export async function setup(config: Partial<Config> = {}, now: () => number = () => Date.now()): Promise<Harness> {
  const made = await mkdtemp(join(tmpdir(), 'process-manager-'));
  const dir = await realpath(made);
  let changes = 0;
  const exits: ExitInfo[] = [];
  const manager = new ProcessManager(
    { ...DEFAULT_CONFIG, stopGraceSec: 0.3, ...config },
    {
      spawn: (command, args, options) => spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] }),
      connect: tcpConnect,
      now,
      env: process.env,
      logDir: join(dir, 'logs'),
      kill: (pid, signal) => {
        process.kill(pid, signal);
      },
    },
    {
      onChange: () => {
        changes += 1;
      },
      onExit: (info) => {
        exits.push(info);
      },
    },
  );
  current = { dir, manager, exits, changes: () => changes };
  return current;
}

const SETTLE_MS = 250;

export async function cleanup(): Promise<void> {
  if (current !== undefined) {
    const { manager, dir } = current;
    current = undefined;
    await manager.stopAll(100);
    await sleep(SETTLE_MS);
    await rm(dir, { recursive: true, force: true });
  }
}

type Listening = { once: (event: 'error', listener: () => void) => void };

async function listen(host: string, port: number): Promise<{ port: number; close: () => Promise<void> } | undefined> {
  const server = createServer();
  const { promise, resolve } = Promise.withResolvers<boolean>();
  (server as Listening).once('error', () => {
    resolve(false);
  });
  server.listen(port, host, () => {
    resolve(true);
  });
  if (!(await promise)) {
    return undefined;
  }
  const address = server.address();
  return {
    port: typeof address === 'object' && address !== null ? address.port : 0,
    close: async () => {
      const closed = Promise.withResolvers<boolean>();
      server.close(() => {
        closed.resolve(true);
      });
      await closed.promise;
    },
  };
}

export async function freePort(): Promise<number> {
  const server = await listen('127.0.0.1', 0);
  const port = server?.port ?? 0;
  await server?.close();
  return port;
}

export async function canBindIpv6(): Promise<boolean> {
  const server = await listen('::1', 0);
  await server?.close();
  return server !== undefined;
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
