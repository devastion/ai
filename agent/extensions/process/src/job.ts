import type { ChildProcessByStdio } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

import { describeError } from '@devastion/pi-lib';

import { LineBuffer } from './buffer.ts';
import type { Stream } from './buffer.ts';
import { FILE_MODE, ensureLogDir, logFileName } from './files.ts';
import type { ReadyParams } from './validate.ts';

export type Child = ChildProcessByStdio<Writable, Readable, Readable>;

export type SpawnOptions = {
  readonly cwd: string;
  readonly detached: true;
  readonly stdio: readonly ['pipe', 'pipe', 'pipe'];
  readonly env: NodeJS.ProcessEnv;
};

export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => Child;

export type JobSpec = {
  readonly name: string;
  readonly command: string;
  readonly cwd: string;
  /** The ready check as the caller gave it, kept for `restart`. */
  readonly ready: ReadyParams | undefined;
};

export type JobOptions = {
  readonly spawn: SpawnFn;
  readonly env: NodeJS.ProcessEnv;
  readonly logDir: string;
  readonly bufferLines: number;
  readonly startedAt: number;
  readonly now: () => number;
  readonly onExit: (job: Job) => void;
};

/** Time for `close` after `exit`, so that output of the last moments is not lost. */
const CLOSE_WAIT_MS = 200;

/** One background process: its log, state and exit. */
export class Job {
  public readonly name: string;
  public readonly command: string;
  public readonly cwd: string;
  public readonly ready: ReadyParams | undefined;
  public readonly startedAt: number;
  public readonly logPath: string;
  public readonly buffer: LineBuffer;
  public readonly exited: Promise<boolean>;
  public readonly pid: number | undefined;
  public state: 'running' | 'exited' = 'running';
  public code: number | undefined = undefined;
  public signal: string | undefined = undefined;
  public endedAt: number | undefined = undefined;
  /** Where the next `logs since last` starts. */
  public cursor = 0;
  /** True once the agent stopped it. */
  public stopping = false;
  /** Set when writing the log file failed. */
  public logFailure: string | undefined = undefined;

  readonly #child: Child;
  readonly #log: WriteStream;
  readonly #listeners = new Set<(line: string) => void>();
  readonly #onExit: (job: Job) => void;
  readonly #now: () => number;
  readonly #finish: (value: boolean) => void;
  #finished = false;
  #draining = false;
  #watching = 0;

  /** Creates the log directory, then spawns. Throws when the directory is not private. */
  public static async create(spec: JobSpec, options: JobOptions): Promise<Job> {
    await ensureLogDir(options.logDir);
    return new Job(spec, options);
  }

  private constructor(spec: JobSpec, options: JobOptions) {
    this.name = spec.name;
    this.command = spec.command;
    this.cwd = spec.cwd;
    this.ready = spec.ready;
    this.startedAt = options.startedAt;
    this.#onExit = options.onExit;
    this.#now = options.now;
    const { promise, resolve } = Promise.withResolvers<boolean>();
    this.exited = promise;
    this.#finish = resolve;
    this.logPath = join(options.logDir, logFileName(spec.name, options.startedAt));
    this.buffer = new LineBuffer(options.bufferLines, (line) => {
      this.#onLine(line);
    });
    // Spawn first: when it throws, no log file is left open.
    this.#child = options.spawn('bash', ['-c', spec.command], {
      cwd: spec.cwd,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: options.env,
    });
    this.pid = this.#child.pid;
    // 'wx': never write through a file or symlink that already exists at this path.
    this.#log = createWriteStream(this.logPath, { flags: 'wx', mode: FILE_MODE });
    this.#log.on('error', (error) => {
      this.logFailure = describeError(error);
    });
    this.#wire();
  }

  /** True while a tool call waits on this process and will report its exit itself. */
  public get watched(): boolean {
    return this.#watching > 0;
  }

  public beginWatch(): void {
    this.#watching += 1;
  }

  public endWatch(): void {
    this.#watching -= 1;
  }

  /** Read after an `await`, where `state` would stay narrowed to `running`. */
  public hasExited(): boolean {
    return this.state === 'exited';
  }

  public markStopping(): void {
    this.stopping = true;
  }

  /** Moves the `logs since last` cursor to the end of the log. */
  public markSeen(index = this.buffer.total): void {
    this.cursor = index;
  }

  /** Calls `listener` for each new log line; returns the unsubscribe function. */
  public subscribe(listener: (line: string) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Writes to the process's stdin. Throws when the process has exited. */
  public sendInput(text: string): void {
    if (this.state === 'exited') {
      throw new Error(`${this.name} has exited`);
    }
    this.#child.stdin.write(text);
  }

  #wire(): void {
    const child = this.#child;
    child.stdin.on('error', (): void => undefined);
    for (const [name, stream] of [
      ['stdout', child.stdout],
      ['stderr', child.stderr],
    ] as const) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        this.#data(name, chunk);
      });
    }
    const closed = Promise.withResolvers<boolean>();
    child.once('close', () => {
      closed.resolve(true);
    });
    child.once('exit', (code, signal) => {
      void this.#end(code ?? undefined, signal ?? undefined, closed.promise);
    });
    child.once('error', (error) => {
      if (child.pid === undefined) {
        this.buffer.write('stderr', `spawn failed: ${error.message}\n`);
        closed.resolve(true);
        void this.#end(undefined, undefined, closed.promise);
      }
    });
  }

  #data(stream: Stream, chunk: string): void {
    this.buffer.write(stream, chunk);
    if (this.#log.writableNeedDrain && !this.#draining) {
      this.#draining = true;
      this.#child.stdout.pause();
      this.#child.stderr.pause();
      this.#log.once('drain', () => {
        this.#draining = false;
        this.#child.stdout.resume();
        this.#child.stderr.resume();
      });
    }
  }

  #onLine(line: string): void {
    if (!this.#log.destroyed && !this.#log.writableEnded) {
      this.#log.write(`${line}\n`);
    }
    for (const listener of this.#listeners) {
      listener(line);
    }
  }

  async #end(
    code: number | undefined,
    signal: string | undefined,
    closed: Promise<boolean>,
  ): Promise<void> {
    if (this.#finished) {
      return;
    }
    this.#finished = true;
    this.state = 'exited';
    this.code = code;
    this.signal = signal;
    this.endedAt = this.#now();
    await Promise.race([closed, sleep(CLOSE_WAIT_MS, false)]);
    this.buffer.flush();
    this.#log.end();
    this.#finish(true);
    this.#onExit(this);
  }
}
