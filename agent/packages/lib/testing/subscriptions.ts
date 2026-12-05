import type { EventBus } from '@earendil-works/pi-coding-agent';

export type SubscriptionTracker = {
  /** Handlers on the channel that are subscribed now. */
  readonly live: () => number;
  /** Handlers ever subscribed on the channel. */
  readonly total: () => number;
};

/**
 * Wraps `bus.on` in place so a test can count the handlers on `channel`, e.g. to prove that a
 * restart replaces its listener instead of adding a second one. Wrap before the code subscribes.
 */
export function trackSubscriptions(bus: EventBus, channel: string): SubscriptionTracker {
  const on = bus.on.bind(bus);
  let live = 0;
  let total = 0;
  bus.on = (name, handler) => {
    const off = on(name, handler);
    if (name !== channel) {
      return off;
    }
    live += 1;
    total += 1;
    let subscribed = true;
    return () => {
      if (subscribed) {
        subscribed = false;
        live -= 1;
      }
      off();
    };
  };
  return { live: () => live, total: () => total };
}
