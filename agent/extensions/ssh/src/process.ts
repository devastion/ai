/* oxlint-disable typescript/prefer-readonly-parameter-types -- child processes, streams and buffers are mutable platform types */
import type { ChildProcess } from 'node:child_process';

import { TimeoutError } from './errors.ts';

export const MS_PER_SECOND = 1000;

export type ExecOptions = {
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number | undefined;
  /** Content for the command's stdin. */
  readonly stdin?: Uint8Array | undefined;
  /** When set, stdout and stderr go here as they arrive and `stdout` stays empty. */
  readonly onData?: ((data: Buffer) => void) | undefined;
};

export type ExecResult = {
  readonly code: number | null;
  readonly stdout: Buffer;
  readonly stderr: string;
};

/** A stdin that the command closed early is reported through the exit code, not as an error. */
export function ignoreStdinErrors(child: ChildProcess): void {
  child.stdin?.on('error', () => {
    // EPIPE: the command ended before reading all of its input.
  });
}

/** One `ssh` child: collects its output and settles once, on close, abort or timeout. */
export class Execution {
  public readonly result: Promise<ExecResult>;
  private readonly child: ChildProcess;
  private readonly options: ExecOptions;
  private readonly out: Buffer[] = [];
  private readonly err: Buffer[] = [];
  private readonly done = Promise.withResolvers<ExecResult>();
  private failure: Error | undefined;
  private timer: NodeJS.Timeout | undefined;

  public constructor(child: ChildProcess, options: ExecOptions) {
    this.child = child;
    this.options = options;
    this.result = this.done.promise;
    this.watchLimits();
    this.collect();
    this.listen();
    ignoreStdinErrors(child);
    child.stdin?.end(options.stdin);
  }

  private listen(): void {
    this.child.on('error', (error: Error) => {
      this.finish(() => {
        this.done.reject(this.failure ?? error);
      });
    });
    this.child.on('close', (code: number | null, killedBy: NodeJS.Signals | null) => {
      this.finish(() => {
        this.settle(code, killedBy);
      });
    });
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.child.kill();
  }

  private watchLimits(): void {
    const { signal, timeoutMs } = this.options;
    signal?.addEventListener(
      'abort',
      () => {
        this.fail(new Error('aborted'));
      },
      { once: true },
    );
    if (timeoutMs !== undefined && timeoutMs > 0) {
      this.timer = setTimeout(() => {
        this.fail(
          new TimeoutError(`ssh: operation timed out after ${String(timeoutMs / MS_PER_SECOND)}s`),
        );
      }, timeoutMs);
    }
  }

  private collect(): void {
    const { onData } = this.options;
    this.child.stdout?.on('data', (data: Buffer) => {
      if (onData === undefined) {
        this.out.push(data);
      } else {
        onData(data);
      }
    });
    this.child.stderr?.on('data', (data: Buffer) => {
      this.err.push(data);
      onData?.(data);
    });
  }

  private finish(settle: () => void): void {
    clearTimeout(this.timer);
    settle();
  }

  private settle(code: number | null, killedBy: NodeJS.Signals | null): void {
    if (this.failure !== undefined) {
      this.done.reject(this.failure);
    } else if (code === null) {
      this.done.reject(new Error(`ssh: terminated by signal ${killedBy ?? 'unknown'}`));
    } else {
      this.done.resolve({
        code,
        stdout: Buffer.concat(this.out),
        stderr: Buffer.concat(this.err).toString('utf8'),
      });
    }
  }
}
