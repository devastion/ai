import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';
import type { ResultPromise } from 'execa';

import { transpile } from './transpile.ts';

const SCRIPT = join(import.meta.dirname, 'transpile.ts');

type Workspace = {
  scratch: string;
  output: string;
  mkdir: (path: string, options?: { recursive: true }) => Promise<string | undefined>;
  chmod: (path: string, mode: number) => Promise<void>;
  writeFile: (path: string, data: string) => Promise<void>;
  runNode: (
    args: string[],
    cancelSignal?: AbortSignal,
  ) => ResultPromise<{ killSignal: 'SIGKILL'; cancelSignal: AbortSignal }>;
  runCli: (...args: string[]) => Promise<void>;
  runTranspile: typeof transpile;
  removeScratch: () => Promise<void>;
};

export async function createWorkspace(signal: AbortSignal): Promise<Workspace> {
  signal.throwIfAborted();
  const scratch = await mkdtemp(join(tmpdir(), 'transpile-test-'));
  if (signal.aborted) {
    await rm(scratch, { recursive: true, force: true });
    signal.throwIfAborted();
  }
  const output = join(scratch, 'config');
  const writes: Array<Promise<unknown>> = [];
  let closed = false;

  function mutate<T extends Promise<unknown>>(start: () => T): T {
    signal.throwIfAborted();
    if (closed) {
      throw new Error('Transpile test workspace is closed');
    }
    const operation = start();
    writes.push(Promise.allSettled([operation]));
    return operation;
  }

  function runNode(args: string[], cancelSignal = signal) {
    return mutate(() =>
      execa(process.execPath, args, {
        cancelSignal: AbortSignal.any([signal, cancelSignal]),
        killSignal: 'SIGKILL',
      }),
    );
  }

  async function runCli(...args: string[]): Promise<void> {
    await runNode([SCRIPT, ...args]);
  }

  function runTranspile(...args: Parameters<typeof transpile>): Promise<number> {
    return mutate(() => transpile(...args));
  }

  async function removeScratch(): Promise<void> {
    // Close admission before draining writes: a timed-out body can still resume after an await.
    closed = true;
    await Promise.all(writes);
    await rm(scratch, { recursive: true, force: true });
  }

  return {
    scratch,
    output,
    mkdir: (path, options): Promise<string | undefined> => mutate(() => mkdir(path, options)),
    chmod: (path, mode): Promise<void> => mutate(() => chmod(path, mode)),
    writeFile: (path, data): Promise<void> => mutate(() => writeFile(path, data)),
    runNode,
    runCli,
    runTranspile,
    removeScratch,
  };
}
