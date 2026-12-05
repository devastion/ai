import { trackSubscriptions } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

// Raw wire names, not the shared constants: these tests pin what the ssh extension sends and hears.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';
const CONNECTED = { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } };

type Harness = ReturnType<typeof createHarness>;

type Setup = {
  readonly h: Harness;
  readonly requests: unknown[];
  readonly live: () => number;
  readonly total: () => number;
};

function setup(): Setup {
  const h = createHarness('/repo');
  const { live, total } = trackSubscriptions(h.core.events, STATUS);
  const requests: unknown[] = [];
  h.core.events.on(REQUEST, (payload) => {
    requests.push(payload);
  });
  return { h, requests, live, total };
}

/** `true` when `/edit-safety` reports the checks off, which with defaults means ssh is active. */
async function paused(h: Harness): Promise<boolean> {
  await h.command('');
  return h.notifications.at(-1)?.message.startsWith('edit-safety: off') ?? false;
}

async function shutdown(h: Harness): Promise<void> {
  await h.core.emit('session_shutdown', { type: 'session_shutdown' }, h.ctx);
}

describe('edit-safety ssh status protocol', () => {
  it('asks once per session start with an empty payload', async () => {
    const { h, requests } = setup();
    await h.start();

    expect(requests).toStrictEqual([{}]);

    await h.start();

    expect(requests).toStrictEqual([{}, {}]);
  });

  it('applies an answer published inline during the request', async () => {
    const { h } = setup();
    h.core.events.on(REQUEST, () => {
      h.core.events.emit(STATUS, CONNECTED);
    });
    await h.start();

    await expect(paused(h)).resolves.toStrictEqual(true);
  });

  it('stays local when nothing answers', async () => {
    const { h, live } = setup();
    await h.start();

    await expect(paused(h)).resolves.toStrictEqual(false);
    expect(live()).toBe(1);
  });

  it('ignores invalid payloads and treats an active object without a path as active', async () => {
    const { h } = setup();
    await h.start();
    for (const payload of ['x', {}, { active: 'yes' }, { active: 1 }, null, undefined]) {
      h.core.events.emit(STATUS, payload);
    }

    await expect(paused(h)).resolves.toStrictEqual(false);

    h.core.events.emit(STATUS, { active: {} });

    await expect(paused(h)).resolves.toStrictEqual(true);

    h.core.events.emit(STATUS, { active: 'yes' });

    await expect(paused(h)).resolves.toStrictEqual(true);

    h.core.events.emit(STATUS, { active: null });

    await expect(paused(h)).resolves.toStrictEqual(false);
  });

  it('stops listening on shutdown', async () => {
    const { h, live } = setup();
    await h.start();
    await shutdown(h);

    expect(live()).toBe(0);

    h.core.events.emit(STATUS, CONNECTED);

    await expect(paused(h)).resolves.toStrictEqual(false);
  });

  it('replaces the listener on restart and resets to local', async () => {
    const { h, live, total } = setup();
    let answer = true;
    h.core.events.on(REQUEST, () => {
      if (answer) {
        h.core.events.emit(STATUS, CONNECTED);
      }
    });
    await h.start();

    await expect(paused(h)).resolves.toStrictEqual(true);

    answer = false;
    await h.start();

    await expect(paused(h)).resolves.toStrictEqual(false);
    expect([live(), total()]).toStrictEqual([1, 2]);
  });

  it('assigns the unsubscribe only after the request returns', async () => {
    // A shutdown that runs inside the request sees no unsubscribe yet, so the new listener stays.
    const { h, live } = setup();
    h.core.events.on(REQUEST, () => {
      void shutdown(h);
    });
    await h.start();

    expect(live()).toBe(1);

    h.core.events.emit(STATUS, CONNECTED);

    await expect(paused(h)).resolves.toStrictEqual(true);
  });

  it('neither listens nor requests while the config loads, so a status sent then is missed', async () => {
    const { h, requests, live } = setup();
    await h.start();
    const pending = h.start();

    expect([live(), requests.length]).toStrictEqual([0, 1]);

    h.core.events.emit(STATUS, CONNECTED);
    await pending;

    expect([live(), requests.length]).toStrictEqual([1, 2]);
    await expect(paused(h)).resolves.toStrictEqual(false);
  });

  it('still subscribes after a shutdown that lands during the config load (known race, kept)', async () => {
    const { h, requests, live } = setup();
    const pending = h.start();
    void shutdown(h);

    expect([live(), requests.length]).toStrictEqual([0, 0]);

    await pending;

    expect([live(), requests.length]).toStrictEqual([1, 1]);
  });
});
