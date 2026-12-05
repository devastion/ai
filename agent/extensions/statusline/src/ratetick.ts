import { needsRateRender, visibleRateLimits } from './ratelimit.ts';
import type { Store } from './store.ts';

/** Idle re-render period, so rate limit countdowns advance and expired windows go away. */
export const RATE_TICK_MS = 15_000;

/**
 * Re-renders while idle when a rate limit of the current provider counts down or expired since the
 * previous check. `busy` is true while another ticker (the stopwatch) already re-renders.
 */
export function startRateTicker(store: Store, busy: () => boolean): NodeJS.Timeout {
  let checkedAt = Date.now();
  const timer = setInterval(() => {
    const { model, rateLimits } = store.state;
    const since = checkedAt;
    checkedAt = Date.now();
    if (busy() || model === undefined) {
      return;
    }
    const previous = visibleRateLimits(model.provider, rateLimits.get(model.provider) ?? [], since);
    if (needsRateRender(previous, since, checkedAt)) {
      store.notify();
    }
  }, RATE_TICK_MS);
  timer.unref();
  return timer;
}
