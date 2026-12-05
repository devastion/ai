import { deferred } from '@devastion/pi-lib/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readConfig } from '../src/config.ts';
import { SHUTDOWN_SETTLE_MS } from '../src/core.ts';
import type { Config } from '../src/types.ts';
import { basicAuth, never, silence, startBridgeServer, tempConfig, TOKEN } from './bridge-server.ts';
import type { BridgeServer, Reply, TempConfig } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';
import type { FakePi, SetupOptions } from './fake-pi.ts';

const SESSION_ID = '7f48b72628e370cf';
const DELETE_PATH = `/v1/sessions/${SESSION_ID}`;
const DELETE_TIMEOUT_MS = 1000;

async function settleIo(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 50);
  });
}

describe('lifecycle', () => {
  let server: BridgeServer;
  let file: TempConfig;
  let fakes: FakePi[] = [];

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(silence);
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

  function start(options: Partial<SetupOptions> = {}): FakePi {
    const fake = createFakePi({ loadConfig: () => readConfig(file.path), ...options });
    fakes.push(fake);
    return fake;
  }

  async function polling(): Promise<void> {
    await server.waitFor((request) => request.url.startsWith('/v1/inbox') && !request.aborted);
  }

  describe('shutdown', () => {
    it('aborts the long poll and resolves only after the DELETE is answered', async () => {
      const answer = deferred<Reply>();
      server.route('DELETE /v1/sessions/', () => answer.promise);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await polling();
      let done = false;
      async function stop(): Promise<void> {
        await pi.emit('session_shutdown', { reason: 'quit' });
        done = true;
      }
      const shutdown = stop();
      const removal = await server.waitFor((request) => request.method === 'DELETE');
      await settleIo();

      expect(done).toStrictEqual(false);
      expect([removal.url, removal.authorization]).toStrictEqual([DELETE_PATH, basicAuth(TOKEN)]);

      answer.resolve({ status: 200 });
      await shutdown;
      const poll = server.requests.find((request) => request.url.startsWith('/v1/inbox'));

      expect([done, poll?.aborted, pi.core.getSession()]).toStrictEqual([true, true, null]);
    });

    it('is idempotent and ignores events from the stopped instance', async () => {
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await polling();
      await pi.emit('session_shutdown', { reason: 'quit' });
      await pi.emit('session_shutdown', { reason: 'quit' });
      await pi.emit('agent_start');
      await pi.emit('turn_end');
      await settleIo();

      expect(server.log()).toStrictEqual(['POST /v1/sessions', 'GET /v1/inbox', `DELETE ${DELETE_PATH}`]);
    });

    it('lets an in-flight registration land before the DELETE, then stops', async () => {
      const registration = deferred<Reply>();
      server.route('POST /v1/sessions', () => registration.promise);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await server.waitFor((request) => request.url === '/v1/sessions');
      const shutdown = pi.emit('session_shutdown', { reason: 'quit' });
      await settleIo();

      expect(server.log()).toStrictEqual(['POST /v1/sessions']);

      registration.resolve({ status: 200 });
      await shutdown;
      await settleIo();

      expect(server.log()).toStrictEqual(['POST /v1/sessions', `DELETE ${DELETE_PATH}`]);
    });

    it('lets an in-flight event post land before the DELETE', async () => {
      const event = deferred<Reply>();
      server.route('POST /v1/events', () => event.promise);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await polling();
      await pi.emit('agent_start');
      await server.waitFor((request) => request.url === '/v1/events');
      const shutdown = pi.emit('session_shutdown', { reason: 'quit' });
      await settleIo();

      expect(server.requests.some((request) => request.method === 'DELETE')).toStrictEqual(false);

      event.resolve({ status: 202 });
      await shutdown;

      expect(server.log().slice(-2)).toStrictEqual(['POST /v1/events', `DELETE ${DELETE_PATH}`]);
    });

    it('does not register when shutdown comes during the config read', async () => {
      const read = deferred<Config>();
      let reads = 0;
      const pi = start({
        loadConfig: () => {
          reads += 1;
          // The first read is the factory's feature read; the second is the registration.
          return reads === 1 ? Promise.resolve({ port: server.port, token: TOKEN }) : read.promise;
        },
      });
      await pi.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(reads).toStrictEqual(2);
      });
      await pi.emit('session_shutdown', { reason: 'quit' });
      read.resolve({ port: server.port, token: TOKEN });
      await settleIo();

      expect(server.requests).toStrictEqual([]);
    });

    it('waits at most the settle cap for a hung post, then sends the DELETE', async () => {
      server.route('POST /v1/events', never);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await polling();
      await pi.emit('agent_start');
      await server.waitFor((request) => request.url === '/v1/events');
      const began = Date.now();
      await pi.emit('session_shutdown', { reason: 'quit' });
      const elapsed = Date.now() - began;

      expect(server.log().at(-1)).toStrictEqual(`DELETE ${DELETE_PATH}`);
      expect(elapsed >= SHUTDOWN_SETTLE_MS - 50 && elapsed < SHUTDOWN_SETTLE_MS + 500).toStrictEqual(true);
    });

    it('gives up on a hung DELETE after its timeout', async () => {
      server.route('DELETE /v1/sessions/', never);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await polling();
      const began = Date.now();
      await pi.emit('session_shutdown', { reason: 'quit' });
      const elapsed = Date.now() - began;

      expect(elapsed >= DELETE_TIMEOUT_MS - 50 && elapsed < DELETE_TIMEOUT_MS + 500).toStrictEqual(true);
    });

    it('writes no title after shutdown when the feature read finishes late', async () => {
      const features = deferred<Config>();
      let reads = 0;
      const pi = start({
        loadConfig: () => {
          reads += 1;
          return reads === 1 ? features.promise : Promise.resolve({ port: server.port, token: TOKEN });
        },
      });
      await pi.emit('session_start', { reason: 'startup' });
      await pi.emit('session_shutdown', { reason: 'quit' });
      features.resolve({ port: server.port, token: TOKEN });
      await settleIo();

      expect(pi.titles).toStrictEqual([]);
    });
  });

  describe('reload', () => {
    it('finishes the old DELETE before the new instance registers the same session id', async () => {
      const old = start();
      await old.emit('session_start', { reason: 'startup' });
      await polling();
      // Pi awaits session_shutdown before it calls the factory again and emits session_start.
      await old.emit('session_shutdown', { reason: 'reload' });
      const next = start();
      await next.emit('session_start', { reason: 'reload' });
      await server.waitFor((request) => request.url.startsWith('/v1/inbox') && !request.aborted);
      await old.emit('agent_start');
      await next.emit('agent_start');
      await server.waitFor((request) => request.url === '/v1/events');
      await settleIo();

      expect(server.log()).toStrictEqual([
        'POST /v1/sessions',
        'GET /v1/inbox',
        `DELETE ${DELETE_PATH}`,
        'POST /v1/sessions',
        'GET /v1/inbox',
        'POST /v1/events',
      ]);

      const deleted = server.requests.findIndex((request) => request.method === 'DELETE');

      expect(server.requests[deleted]?.answered).toStrictEqual(true);
      expect([old.core.getSession(), next.core.getSession()?.sessionId]).toStrictEqual([null, SESSION_ID]);
    });

    it('keeps two live instances apart: stopping one leaves the other polling', async () => {
      const first = start();
      const second = start({ context: { sessionFile: '/sessions/two.jsonl' } });
      await first.emit('session_start', { reason: 'startup' });
      await second.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(server.requests.filter((request) => request.url.startsWith('/v1/inbox'))).toHaveLength(2);
      });
      await first.emit('session_shutdown', { reason: 'quit' });
      await second.emit('turn_end');
      await server.waitFor((request) => request.url === '/v1/events');
      const polls = server.requests.filter((request) => request.url.startsWith('/v1/inbox'));
      const state = new Map(polls.map((request) => [request.url, request.aborted]));

      expect(Object.fromEntries(state)).toStrictEqual({
        [`/v1/inbox?sessionId=${SESSION_ID}&wait=25`]: true,
        '/v1/inbox?sessionId=1da7e918a2813e48&wait=25': false,
      });

      const event = server.requests.find((request) => request.url === '/v1/events');

      expect(JSON.parse(event?.body ?? '{}')).toMatchObject({ sessionId: '1da7e918a2813e48' });
    });

    it('documents the residual race: a DELETE that outlives its timeout overlaps the next registration', async () => {
      // The bridge holds the DELETE past the client's 1 s timeout. The client stops waiting, so the
      // next instance registers while the server may still apply the stale DELETE afterwards.
      server.route('DELETE /v1/sessions/', never);
      const old = start();
      await old.emit('session_start', { reason: 'startup' });
      await polling();
      await old.emit('session_shutdown', { reason: 'reload' });
      const next = start();
      await next.emit('session_start', { reason: 'reload' });
      await vi.waitFor(() => {
        expect(server.requests.filter((request) => request.url === '/v1/sessions')).toHaveLength(2);
      });
      const removal = server.requests.find((request) => request.method === 'DELETE');

      expect([removal?.answered, removal?.aborted]).toStrictEqual([false, true]);
    });
  });
});
