/* oxlint-disable typescript/prefer-readonly-parameter-types, unicorn/no-null -- child processes, streams and buffers are mutable platform types; a child closed by a signal reports a null exit code */
import type { ChildProcess } from 'node:child_process';

import { ignoreStdinErrors } from './process.ts';

/** One `ssh` child whose stdout is consumed as a stream. */
export class StreamRun {
  public yielded = false;
  /** A spawn failure, such as a missing `ssh` binary. */
  public error: Error | undefined;
  public readonly closed: Promise<number | null>;
  private readonly child: ChildProcess;
  private readonly err: Buffer[] = [];
  private readonly signal: AbortSignal | undefined;
  private readonly onAbort = (): void => {
    this.child.kill();
  };
  private finished = false;

  public constructor(child: ChildProcess, signal: AbortSignal | undefined) {
    this.child = child;
    this.signal = signal;
    const closed = Promise.withResolvers<number | null>();
    this.closed = closed.promise;
    child.on('error', (error: Error) => {
      this.error = error;
      closed.resolve(null);
    });
    child.on('close', (code: number | null) => {
      closed.resolve(code);
    });
    child.stderr?.on('data', (data: Buffer) => {
      this.err.push(data);
    });
    ignoreStdinErrors(child);
    child.stdin?.end();
    signal?.addEventListener('abort', this.onAbort, { once: true });
  }

  public get stderr(): string {
    return Buffer.concat(this.err).toString('utf8');
  }

  /** Throws the spawn error, or `aborted` when the signal fired. */
  public throwIfInterrupted(): void {
    if (this.error !== undefined) {
      throw this.error;
    }
    if (this.signal?.aborted === true) {
      throw new Error('aborted');
    }
  }

  public async *chunks(): AsyncGenerator<Uint8Array> {
    const stdout = this.child.stdout as AsyncIterable<unknown> | null;
    for await (const chunk of stdout ?? []) {
      if (chunk instanceof Uint8Array) {
        this.yielded = true;
        yield chunk;
      }
    }
  }

  public markFinished(): void {
    this.finished = true;
  }

  /** Kills the child unless it already ended, and stops listening for aborts. */
  public dispose(): void {
    this.signal?.removeEventListener('abort', this.onAbort);
    if (!this.finished) {
      this.child.kill();
    }
  }
}
