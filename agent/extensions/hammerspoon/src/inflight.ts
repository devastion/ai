import { delay } from './util.ts';

/** Requests that change bridge state, so shutdown can let them land before the DELETE. */
export type InFlight = {
  /** Awaits `work` and keeps it listed until it settles. */
  track: (work: Promise<void>) => Promise<void>;
  /** Waits for every listed request to settle, or `capMs`, whichever comes first. Never rejects. */
  settle: (capMs: number) => Promise<void>;
};

async function quietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch {
    // The caller that started the work reports its error.
  }
}

export function createInFlight(): InFlight {
  const pending = new Set<Promise<void>>();
  return {
    track: async (work) => {
      const entry = quietly(work);
      pending.add(entry);
      try {
        await work;
      } finally {
        pending.delete(entry);
      }
    },
    settle: async (capMs) => {
      if (pending.size === 0) {
        return;
      }
      const timer = new AbortController();
      await Promise.race([Promise.all(pending), delay(capMs, timer.signal)]);
      timer.abort();
    },
  };
}
