import { trackSubscriptions } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createDiagnostics } from '../src/index.ts';
import { createHarness } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

// Raw wire names, not the shared constants: these tests pin what the ssh extension sends and hears.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';
const CONNECTED = { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } };

type Setup = {
  readonly h: Harness;
  readonly requests: unknown[];
  readonly live: () => number;
  readonly total: () => number;
};

function setup(): Setup {
  const h = createHarness();
  const { live, total } = trackSubscriptions(h.core.events, STATUS);
  const requests: unknown[] = [];
  h.core.events.on(REQUEST, (payload) => {
    requests.push(payload);
  });
  createDiagnostics(h.core.api, h.deps);
  return { h, requests, live, total };
}

function status(h: Harness): string | undefined {
  return h.statuses.get('diagnostics');
}

async function shutdown(h: Harness): Promise<void> {
  await h.core.emit('session_shutdown', { type: 'session_shutdown' }, h.ctx());
}

describe('diagnostics ssh status protocol', () => {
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

    expect(status(h)).toBe('diag off (ssh)');
  });

  it('stays local when nothing answers', async () => {
    const { h, live } = setup();
    await h.start();

    expect(status(h)).toBeUndefined();
    expect(live()).toBe(1);
  });

  it('ignores invalid payloads and treats an active object without a path as active', async () => {
    const { h } = setup();
    await h.start();
    for (const payload of ['x', {}, { active: 'yes' }, { active: 1 }, null, undefined]) {
      h.core.events.emit(STATUS, payload);
    }

    expect(status(h)).toBeUndefined();

    h.core.events.emit(STATUS, { active: {} });

    expect(status(h)).toBe('diag off (ssh)');

    h.core.events.emit(STATUS, { active: 'yes' });

    expect(status(h)).toBe('diag off (ssh)');

    h.core.events.emit(STATUS, { active: null });

    expect(status(h)).toBeUndefined();
  });

  it('stops listening on shutdown', async () => {
    const { h, live } = setup();
    await h.start();
    await shutdown(h);

    expect(live()).toBe(0);

    h.core.events.emit(STATUS, CONNECTED);

    expect(status(h)).toBeUndefined();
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

    expect(status(h)).toBe('diag off (ssh)');

    answer = false;
    await h.start();

    expect(status(h)).toBeUndefined();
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

    expect(status(h)).toBe('diag off (ssh)');
  });

  it('neither listens nor requests while the config loads, so a status sent then is missed', async () => {
    const { h, requests, live } = setup();
    await h.start();
    const pending = h.start();

    expect([live(), requests.length]).toStrictEqual([0, 1]);

    h.core.events.emit(STATUS, CONNECTED);
    await pending;

    expect([live(), requests.length]).toStrictEqual([1, 2]);
    expect(status(h)).toBeUndefined();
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
