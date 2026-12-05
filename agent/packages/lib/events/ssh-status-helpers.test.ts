import { createEventBus } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestSshStatus, subscribeSshStatus } from './index.ts';
import type { SshStatus } from './index.ts';

// Raw wire names: the helpers must interoperate with code that uses `emit` and `on` directly.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';

describe('subscribeSshStatus', () => {
  it('delivers parsed statuses from raw emits and drops invalid ones', () => {
    const bus = createEventBus();
    const seen: SshStatus[] = [];
    subscribeSshStatus(bus, (status) => {
      seen.push(status);
    });
    bus.emit(STATUS, { active: 'yes' });
    bus.emit(STATUS, { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } });

    expect(seen).toStrictEqual([{ active: true, path: '/srv' }]);
  });

  it('sends no request and unsubscribes only the chosen callback, even when called twice', () => {
    const bus = createEventBus();
    const requests: unknown[] = [];
    bus.on(REQUEST, (payload) => {
      requests.push(payload);
    });
    const first: SshStatus[] = [];
    const second: SshStatus[] = [];
    const stopFirst = subscribeSshStatus(bus, (status) => {
      first.push(status);
    });
    subscribeSshStatus(bus, (status) => {
      second.push(status);
    });
    stopFirst();
    stopFirst();
    bus.emit(STATUS, { active: null });

    expect([requests, first, second]).toStrictEqual([[], [], [{ active: false }]]);
  });
});

describe('subscribeSshStatus with an async callback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hands a rejecting callback to the bus, which awaits and logs it', async () => {
    const logged = vi.spyOn(console, 'error').mockReturnValue();
    const unhandled: unknown[] = [];
    function onUnhandled(reason: unknown): void {
      unhandled.push(reason);
    }
    process.on('unhandledRejection', onUnhandled);
    try {
      const bus = createEventBus();
      const failure = new Error('callback failed');
      subscribeSshStatus(bus, async () => {
        await Promise.resolve();
        throw failure;
      });
      bus.emit(STATUS, { active: null });
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });

      expect(logged.mock.calls).toStrictEqual([[`Event handler error (${STATUS}):`, failure]]);
      expect(unhandled).toStrictEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('requestSshStatus', () => {
  it('emits an empty request on the raw channel and receives an inline response', () => {
    const bus = createEventBus();
    const order: string[] = [];
    const requests: unknown[] = [];
    bus.on(REQUEST, (payload) => {
      requests.push(payload);
      bus.emit(STATUS, { active: null });
    });
    subscribeSshStatus(bus, () => {
      order.push('status');
    });
    requestSshStatus(bus);
    order.push('returned');

    expect(requests).toStrictEqual([{}]);
    expect(order).toStrictEqual(['status', 'returned']);
  });

  it('returns quietly when nothing answers', () => {
    expect(() => {
      requestSshStatus(createEventBus());
    }).not.toThrow();
  });
});
