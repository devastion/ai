import { deleteSession } from './bridge.ts';
import type { InFlight } from './inflight.ts';
import type { Config, Session } from './types.ts';

const DELETE_TIMEOUT_MS = 1000;
/** Longest wait on shutdown for an in-flight registration or event post before the DELETE. */
export const SHUTDOWN_SETTLE_MS = 1000;

/**
 * What the DELETE needs: the session and every endpoint that may hold its registration, without
 * duplicates. Usually one; two when a registration with a new config was in flight after an
 * earlier one succeeded with another.
 */
export type Removal = { s: Session; endpoints: readonly Config[] };

/** `candidates` without nulls and without repeats of the same port and token, in order. */
export function uniqueEndpoints(candidates: ReadonlyArray<Config | null>): Config[] {
  const seen = new Set<string>();
  const result: Config[] = [];
  for (const c of candidates) {
    if (c) {
      const key = `${c.port}\u0000${c.token}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(c);
      }
    }
  }
  return result;
}

/**
 * Builds the shutdown cleanup: let in-flight requests land, then DELETE the registration. Each call
 * awaits the latest cleanup, so a concurrent shutdown resolves only when the same DELETE has.
 */
export function createShutdown(inFlight: InFlight): (due: Removal | null) => Promise<void> {
  let latest: Promise<void> = Promise.resolve();
  return async (due) => {
    if (due) {
      const previous = latest;
      latest = (async (): Promise<void> => {
        await previous;
        await inFlight.settle(SHUTDOWN_SETTLE_MS);
        // In parallel, so two endpoints still cost at most one DELETE timeout.
        await Promise.all(
          due.endpoints.map(async (c) => {
            await deleteSession(c, due.s.sessionId, DELETE_TIMEOUT_MS);
          }),
        );
      })();
    }
    await latest;
  };
}
