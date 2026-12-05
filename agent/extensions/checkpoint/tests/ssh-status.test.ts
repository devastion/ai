import { trackSubscriptions } from '@devastion/pi-lib/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { createSession } from './harness.ts';
import type { Session } from './harness.ts';
import { gitAvailable } from './workspace.ts';

// Raw wire names, not the shared constants: these tests pin what the ssh extension sends and hears.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';
const CONNECTED = { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } };
const OFF = '⎌ off (ssh)';

type Setup = {
  readonly s: Session;
  readonly requests: unknown[];
  readonly live: () => number;
  readonly total: () => number;
};

const sessions: Session[] = [];

function setup(): Setup {
  const s = createSession();
  sessions.push(s);
  const { live, total } = trackSubscriptions(s.pi.api.events, STATUS);
  const requests: unknown[] = [];
  s.pi.api.events.on(REQUEST, (payload) => {
    requests.push(payload);
  });
  return { s, requests, live, total };
}

function status(s: Session): string | undefined {
  return s.ui.statuses.get('checkpoint');
}

async function shutdown(s: Session): Promise<void> {
  await s.pi.emit('session_shutdown', { type: 'session_shutdown' }, s.ctx);
}

describe.runIf(gitAvailable())('checkpoint ssh status protocol', () => {
  afterEach(() => {
    for (const session of sessions.splice(0)) {
      session.workspace.cleanup();
    }
  });

  it('asks once per session start with an empty payload', async () => {
    const { s, requests } = setup();
    await s.start();

    expect(requests).toStrictEqual([{}]);

    await s.start();

    expect(requests).toStrictEqual([{}, {}]);
  });

  it('applies an answer published inline during the request', async () => {
    const { s } = setup();
    s.pi.api.events.on(REQUEST, () => {
      s.pi.publish(STATUS, CONNECTED);
    });
    await s.start();

    expect(status(s)).toBe(OFF);
  });

  it('stays local when nothing answers', async () => {
    const { s, live } = setup();
    await s.start();

    expect(status(s)).toBeUndefined();
    expect(live()).toBe(1);
  });

  it('ignores invalid payloads and treats an active object without a path as active', async () => {
    const { s } = setup();
    await s.start();
    for (const payload of ['x', {}, { active: 'yes' }, { active: 1 }, null, undefined]) {
      s.pi.publish(STATUS, payload);
    }

    expect(status(s)).toBeUndefined();

    s.pi.publish(STATUS, { active: {} });

    expect(status(s)).toBe(OFF);

    s.pi.publish(STATUS, { active: 'yes' });

    expect(status(s)).toBe(OFF);

    s.pi.publish(STATUS, { active: null });

    expect(status(s)).toBeUndefined();
  });

  it('stops listening on shutdown', async () => {
    const { s, live } = setup();
    await s.start();
    await shutdown(s);

    expect(live()).toBe(0);

    s.pi.publish(STATUS, CONNECTED);

    expect(status(s)).toBeUndefined();
  });

  it('replaces the listener on restart and keeps the last ssh state when nothing answers', async () => {
    const { s, live, total } = setup();
    let answer = true;
    s.pi.api.events.on(REQUEST, () => {
      if (answer) {
        s.pi.publish(STATUS, CONNECTED);
      }
    });
    await s.start();

    expect(status(s)).toBe(OFF);

    answer = false;
    await s.start();

    expect(status(s)).toBe(OFF);
    expect([live(), total()]).toStrictEqual([1, 2]);
  });

  it('assigns the unsubscribe before the request', async () => {
    // A shutdown that runs inside the request already sees the new unsubscribe and removes it.
    const { s, live } = setup();
    s.pi.api.events.on(REQUEST, () => {
      void shutdown(s);
    });
    await s.start();

    expect(live()).toBe(0);

    s.pi.publish(STATUS, CONNECTED);

    expect(status(s)).toBeUndefined();
  });
});
