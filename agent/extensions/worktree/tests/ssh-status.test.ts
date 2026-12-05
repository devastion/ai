import { trackSubscriptions } from '@devastion/pi-lib/testing';
import { describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';
import type { Harness } from './fake-pi.ts';

// Raw wire names, not the shared constants: these tests pin what the ssh extension sends and hears.
const STATUS = 'ssh/status/v1';
const REQUEST = 'ssh/status/request/v1';
const CONNECTED = { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } };
const REFUSAL = '/worktree is not available during an ssh session.';

type Setup = {
  readonly h: Harness;
  readonly requests: unknown[];
  readonly live: () => number;
  readonly total: () => number;
};

function setup(): Setup {
  // Only the bare command runs, which never reaches git, so the directory need not exist.
  const h = createHarness({ cwd: '/nonexistent/repo' });
  const { live, total } = trackSubscriptions(h.core.events, STATUS);
  const requests: unknown[] = [];
  h.core.events.on(REQUEST, (payload) => {
    requests.push(payload);
  });
  return { h, requests, live, total };
}

/** `true` when `/worktree` refuses because of ssh; otherwise it answers with its usage line. */
async function refused(h: Harness): Promise<boolean> {
  await h.command('');
  return h.last() === REFUSAL;
}

async function shutdown(h: Harness): Promise<void> {
  await h.core.emit('session_shutdown', { type: 'session_shutdown' }, h.ctx());
}

describe('worktree ssh status protocol', () => {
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

    await expect(refused(h)).resolves.toStrictEqual(true);
  });

  it('stays local when nothing answers', async () => {
    const { h, live } = setup();
    await h.start();

    await expect(refused(h)).resolves.toStrictEqual(false);
    expect(h.last()).toContain('Usage: /worktree');
    expect(live()).toBe(1);
  });

  it('ignores invalid payloads and treats an active object without a path as active', async () => {
    const { h } = setup();
    await h.start();
    for (const payload of ['x', {}, { active: 'yes' }, { active: 1 }, null, undefined]) {
      h.core.events.emit(STATUS, payload);
    }

    await expect(refused(h)).resolves.toStrictEqual(false);

    h.core.events.emit(STATUS, { active: {} });

    await expect(refused(h)).resolves.toStrictEqual(true);

    h.core.events.emit(STATUS, { active: 'yes' });

    await expect(refused(h)).resolves.toStrictEqual(true);

    h.core.events.emit(STATUS, { active: null });

    await expect(refused(h)).resolves.toStrictEqual(false);
  });

  it('stops listening on shutdown', async () => {
    const { h, live } = setup();
    await h.start();
    await shutdown(h);

    expect(live()).toBe(0);

    h.core.events.emit(STATUS, CONNECTED);

    await expect(refused(h)).resolves.toStrictEqual(false);
  });

  it('replaces the listener on restart and keeps the last ssh state when nothing answers', async () => {
    const { h, live, total } = setup();
    let answer = true;
    h.core.events.on(REQUEST, () => {
      if (answer) {
        h.core.events.emit(STATUS, CONNECTED);
      }
    });
    await h.start();

    await expect(refused(h)).resolves.toStrictEqual(true);

    answer = false;
    await h.start();

    await expect(refused(h)).resolves.toStrictEqual(true);
    expect([live(), total()]).toStrictEqual([1, 2]);
  });

  it('assigns the unsubscribe before the request', async () => {
    // A shutdown that runs inside the request already sees the new unsubscribe and removes it.
    const { h, live } = setup();
    h.core.events.on(REQUEST, () => {
      void shutdown(h);
    });
    await h.start();

    expect(live()).toBe(0);

    h.core.events.emit(STATUS, CONNECTED);

    await expect(refused(h)).resolves.toStrictEqual(false);
  });
});
