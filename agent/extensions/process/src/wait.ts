import { setTimeout as sleep } from 'node:timers/promises';

import type { Job } from './job.ts';
import { describeStart, fail } from './outcomes.ts';
import type { Outcome } from './outcomes.ts';
import { waitForReady } from './ready.ts';
import type { ReadyDeps } from './ready.ts';
import type { ReadyCheck } from './validate.ts';

/** The environment of a child: ours, quiet-output defaults, then the config's. */
export function childEnv(
  base: NodeJS.ProcessEnv,
  extra: Readonly<Record<string, string>>,
): NodeJS.ProcessEnv {
  return { ...base, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1', ...extra };
}

async function whenExited(job: Job): Promise<boolean> {
  await job.exited;
  return true;
}

export async function exitedWithin(job: Job, ms: number): Promise<boolean> {
  const cancel = new AbortController();
  try {
    return await Promise.race([whenExited(job), sleep(ms, false, { signal: cancel.signal })]);
  } finally {
    cancel.abort();
  }
}

export const FIRST_OUTPUT_MS = 2000;

/** Waits until a fresh `job` is ready, exited or timed out, and describes what happened. */
export async function awaitStart(
  job: Job,
  wait: { ready: ReadyCheck | undefined; signal: AbortSignal | undefined },
  deps: { connect: ReadyDeps['connect']; now: () => number; stop: () => Promise<void> },
): Promise<Outcome> {
  const { ready, signal } = wait;
  job.beginWatch();
  try {
    const outcome = await waitForReady(
      {
        pattern: ready?.pattern,
        port: ready?.port,
        timeoutMs: ready?.timeoutMs ?? FIRST_OUTPUT_MS,
        signal,
      },
      { existing: [], subscribe: (listener) => job.subscribe(listener), exited: job.exited },
      { connect: deps.connect },
    );
    if (outcome.kind === 'aborted') {
      await deps.stop();
      return fail(`start aborted; ${job.name} stopped`);
    }
    const result = describeStart(job, ready, outcome, deps.now() - job.startedAt);
    job.markSeen();
    return result;
  } finally {
    job.endWatch();
  }
}
