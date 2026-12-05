import { deferred } from '@devastion/pi-lib/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readConfig } from '../src/config.ts';
import { uniqueEndpoints } from '../src/shutdown.ts';
import { never, silence, startBridgeServer, tempConfig, TOKEN } from './bridge-server.ts';
import type { BridgeServer, Reply, TempConfig } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';
import type { FakePi } from './fake-pi.ts';

const DELETE_PATH = '/v1/sessions/7f48b72628e370cf';

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function settleIo(): Promise<void> {
  await sleep(50);
}

describe('shutdown cleanup', () => {
  let server: BridgeServer;
  let file: TempConfig;
  let fakes: FakePi[] = [];
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    errors = vi.spyOn(console, 'error').mockImplementation(silence);
    vi.spyOn(console, 'warn').mockImplementation(silence);
    server = await startBridgeServer();
    file = await tempConfig({ port: server.port, token: TOKEN });
  });

  afterEach(async () => {
    await Promise.all(
      fakes.map(async (fake) => {
        await fake.emit('session_shutdown', { reason: 'quit' });
      }),
    );
    fakes = [];
    await server.close();
    await file.remove();
    vi.restoreAllMocks();
  });

  function start(): FakePi {
    const fake = createFakePi({ loadConfig: () => readConfig(file.path) });
    fakes.push(fake);
    return fake;
  }

  async function polling(): Promise<void> {
    await server.waitFor((request) => request.url.startsWith('/v1/inbox') && !request.aborted);
  }

  it('makes a concurrent shutdown await the same held DELETE', async () => {
    const answer = deferred<Reply>();
    server.route('DELETE /v1/sessions/', () => answer.promise);
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await polling();
    const finished: string[] = [];
    async function stop(name: string): Promise<void> {
      await pi.emit('session_shutdown', { reason: 'quit' });
      finished.push(name);
    }
    const first = stop('first');
    const second = stop('second');
    await server.waitFor((request) => request.method === 'DELETE');
    await settleIo();

    expect(finished).toStrictEqual([]);

    answer.resolve({ status: 200 });
    await Promise.all([first, second]);

    expect(finished.toSorted()).toStrictEqual(['first', 'second']);
    expect(server.log()).toStrictEqual(['POST /v1/sessions', 'GET /v1/inbox', `DELETE ${DELETE_PATH}`]);
  });

  it('still deletes the registration when shutdown comes after a poll failure', async () => {
    let polls = 0;
    server.route('GET /v1/inbox', () => {
      polls += 1;
      return polls === 1 ? { status: 500 } : never();
    });
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'bridge HTTP 500');
    });
    // Shutdown lands in the retry backoff, before the next registration.
    await pi.emit('session_shutdown', { reason: 'quit' });
    await settleIo();

    expect(server.log()).toStrictEqual(['POST /v1/sessions', 'GET /v1/inbox', `DELETE ${DELETE_PATH}`]);
  });

  it('deletes from both the last registered endpoint and a pending one with a new config', async () => {
    const other = await startBridgeServer();
    const held = deferred<Reply>();
    other.route('POST /v1/sessions', () => held.promise);
    let target = { port: server.port, token: TOKEN };
    let polls = 0;
    // The first registration succeeds here; the poll fails and the config now points elsewhere.
    server.route('GET /v1/inbox', () => {
      polls += 1;
      if (polls > 1) {
        return never();
      }
      target = { port: other.port, token: TOKEN };
      return { status: 500 };
    });
    const pi = createFakePi({ loadConfig: () => Promise.resolve(target) });
    fakes.push(pi);
    try {
      await pi.emit('session_start', { reason: 'startup' });
      await other.waitFor((request) => request.method === 'POST' && request.url === '/v1/sessions');
      await pi.emit('session_shutdown', { reason: 'quit' });

      expect([server.log(), other.log()]).toStrictEqual([
        ['POST /v1/sessions', 'GET /v1/inbox', `DELETE ${DELETE_PATH}`],
        ['POST /v1/sessions', `DELETE ${DELETE_PATH}`],
      ]);
    } finally {
      held.resolve({ status: 200 });
      await other.close();
    }
  }, 10_000);

  it.each(['success', 'timeout'])(
    'cleans all endpoints after a switched registration: %s',
    async (outcome) => {
      const other = await startBridgeServer();
      const held = deferred<Reply>();
      let target = { port: server.port, token: TOKEN };
      server.route('GET /v1/inbox', () => {
        target = { port: other.port, token: TOKEN };
        return { status: 500 };
      });
      if (outcome === 'timeout') {
        other.route('POST /v1/sessions', () => held.promise);
      }
      const pi = createFakePi({ loadConfig: () => Promise.resolve(target) });
      fakes.push(pi);
      try {
        await pi.emit('session_start', { reason: 'startup' });
        await other.waitFor((request) => request.method === 'POST' && request.url === '/v1/sessions');
        if (outcome === 'success') {
          await other.waitFor((request) => request.url.startsWith('/v1/inbox'));
        } else {
          await other.waitFor((request) => request.method === 'POST' && request.aborted);
          await settleIo();
        }
        await pi.emit('session_shutdown', { reason: 'quit' });

        expect(server.log()).toContain(`DELETE ${DELETE_PATH}`);
        expect(other.log()).toContain(`DELETE ${DELETE_PATH}`);
      } finally {
        held.resolve({ status: 200 });
        await other.close();
      }
    },
    10_000,
  );

  it('lists each endpoint once by port and token', () => {
    const a = { port: 1, token: 'x' };

    expect(
      uniqueEndpoints([a, null, { port: 1, token: 'x' }, { port: 1, token: 'y' }, { port: 2, token: 'x' }]),
    ).toStrictEqual([a, { port: 1, token: 'y' }, { port: 2, token: 'x' }]);
    expect(uniqueEndpoints([null, null])).toStrictEqual([]);
  });

  it('cancels a pending title write and resets the title before the held DELETE', async () => {
    const answer = deferred<Reply>();
    server.route('DELETE /v1/sessions/', () => answer.promise);
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await vi.waitFor(() => {
      expect(pi.titles).toHaveLength(1);
    });
    await polling();
    // Within the 250 ms write interval: this title is held in a pending timer.
    await pi.emit('agent_start');

    expect(pi.titles).toHaveLength(1);

    const shutdown = pi.emit('session_shutdown', { reason: 'quit' });
    await server.waitFor((request) => request.method === 'DELETE');
    await sleep(300);
    const whileHeld = [...pi.titles];
    answer.resolve({ status: 200 });
    await shutdown;

    expect([whileHeld, pi.titles]).toStrictEqual([
      ['π project ○ ‹7f48›', 'pi'],
      ['π project ○ ‹7f48›', 'pi'],
    ]);
  });
});
