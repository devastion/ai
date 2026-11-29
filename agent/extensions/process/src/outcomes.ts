import type { Job } from './job.ts';
import type { ReadyOutcome } from './ready.ts';
import { DEFAULT_LINES } from './validate.ts';
import type { ReadyCheck } from './validate.ts';

/** What a tool call returns: the text for the model and whether it is an error. */
export type Outcome = { readonly text: string; readonly isError: boolean };

export const RESULT_TAIL_READY = 20;
export const RESULT_TAIL_FAILURE = 40;
export const RESULT_TAIL_STOP = 10;
export const RESULT_TAIL_NOTICE = 20;
export const MS_PER_SECOND = 1000;

export function fail(text: string): Outcome {
  return { text, isError: true };
}

export function withLines(head: string, lines: readonly string[]): Outcome {
  return { text: lines.length === 0 ? head : `${head}\n${lines.join('\n')}`, isError: false };
}

export function failWithLines(head: string, lines: readonly string[]): Outcome {
  return { text: lines.length === 0 ? head : `${head}\n${lines.join('\n')}`, isError: true };
}

/** `0`, `SIGTERM`, or `unknown` for an exit without code and signal. */
export function exitLabel(job: Pick<Job, 'code' | 'signal'>): string {
  return job.code === undefined ? (job.signal ?? 'unknown') : String(job.code);
}

function seconds(ms: number): string {
  return (ms / MS_PER_SECOND).toFixed(1);
}

/** The result of a `start` once its wait ended. `aborted` is handled by the caller. */
export function describeStart(
  job: Job,
  ready: ReadyCheck | undefined,
  outcome: Exclude<ReadyOutcome, { kind: 'aborted' }>,
  elapsedMs: number,
): Outcome {
  const pid = String(job.pid);
  switch (outcome.kind) {
    case 'ready': {
      return withLines(
        `${job.name} ready in ${seconds(elapsedMs)}s (pid ${pid})`,
        job.buffer.tail(RESULT_TAIL_READY),
      );
    }
    case 'exited': {
      return failWithLines(
        `${job.name} exited with code ${exitLabel(job)} after ${seconds(elapsedMs)}s`,
        job.buffer.tail(RESULT_TAIL_FAILURE),
      );
    }
    case 'timeout': {
      return ready === undefined
        ? withLines(`${job.name} started (pid ${pid})`, job.buffer.tail(DEFAULT_LINES))
        : withLines(
            `${job.name} is running but not ready after ${String(ready.timeoutMs / MS_PER_SECOND)}s`,
            job.buffer.tail(RESULT_TAIL_FAILURE),
          );
    }
    default: {
      return outcome satisfies never;
    }
  }
}
