import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readConfig } from '../src/config.ts';
import { basicAuth, silence, startBridgeServer, tempConfig, TOKEN } from './bridge-server.ts';
import type { BridgeServer, Reply, TempConfig } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';
import type { FakePi } from './fake-pi.ts';

describe('bridge wire and auth', () => {
  let server: BridgeServer;
  let file: TempConfig;
  let fake: FakePi | undefined;
  let errors: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    errors = vi.spyOn(console, 'error').mockImplementation(silence);
    vi.spyOn(console, 'warn').mockImplementation(silence);
    server = await startBridgeServer();
    file = await tempConfig({ port: server.port, token: TOKEN });
  });

  afterEach(async () => {
    await fake?.emit('session_shutdown', { reason: 'quit' });
    fake = undefined;
    await server.close();
    await file.remove();
    vi.restoreAllMocks();
  });

  function start(): FakePi {
    fake = createFakePi({ loadConfig: () => readConfig(file.path) });
    return fake;
  }

  it('sends Basic pi:<token> and a JSON content type on every request', async () => {
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await server.waitFor((request) => request.url.startsWith('/v1/inbox'));
    await pi.emit('agent_start');
    await server.waitFor((request) => request.url === '/v1/events');
    await pi.core.bridgeRpc('ping', { a: 1 }, 1000);
    await pi.emit('session_shutdown', { reason: 'quit' });
    fake = undefined;

    expect(server.log()).toStrictEqual([
      'POST /v1/sessions',
      'GET /v1/inbox',
      'POST /v1/events',
      'POST /v1/rpc/ping',
      'DELETE /v1/sessions/7f48b72628e370cf',
    ]);

    const headers = server.requests.map((request) => [request.authorization, request.contentType]);

    expect(headers).toStrictEqual(server.requests.map(() => [basicAuth(TOKEN), 'application/json']));
  });

  it('sends the same header bytes for a token that is valid only after coercion', async () => {
    await file.write({ port: server.port, token: [TOKEN] });
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    const registration = await server.waitFor((request) => request.url === '/v1/sessions');

    expect(registration.authorization).toStrictEqual(basicAuth(TOKEN));
  });

  it('sends nothing and reports once when the token is invalid', async () => {
    await file.write({ port: server.port, token: 'not-a-token' });
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid bridge config');
    });
    await pi.emit('session_shutdown', { reason: 'quit' });
    fake = undefined;

    expect(server.requests).toStrictEqual([]);
    expect(errors).toHaveBeenCalledExactlyOnceWith('[hs-bridge] unavailable:', 'invalid bridge config');
  });

  it('treats a rejected registration as an outage and does not poll', async () => {
    server.route('POST /v1/sessions', () => ({ status: 401 }));
    const pi = start();
    await pi.emit('session_start', { reason: 'startup' });
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'bridge HTTP 401');
    });
    await pi.emit('agent_start');
    await pi.emit('session_shutdown', { reason: 'quit' });
    fake = undefined;

    // A rejected attempt is still tracked for shutdown cleanup, but never starts polling or flushing events.
    expect(server.log()).toStrictEqual(['POST /v1/sessions', 'DELETE /v1/sessions/7f48b72628e370cf']);
  });

  it('calls RPC methods with the session id, the JSON payload and the HTTP status as errors', async () => {
    server.route('POST /v1/rpc/', (request) => ({ status: 200, body: request.body }));
    const pi = start();

    await expect(pi.core.bridgeRpc('echo', { x: 1 }, 1000)).resolves.toStrictEqual({ x: 1 });

    await pi.emit('session_start', { reason: 'startup' });

    await expect(pi.core.bridgeRpc('a/b', [2], 1000)).resolves.toStrictEqual([2]);

    server.route('POST /v1/rpc/fail', () => ({ status: 500 }));

    await expect(pi.core.bridgeRpc('fail', null, 1000)).rejects.toThrow('bridge HTTP 500');

    const urls = server.requests.filter((request) => request.url.startsWith('/v1/rpc/')).map((request) => request.url);

    expect(urls).toStrictEqual([
      '/v1/rpc/echo',
      '/v1/rpc/a%2Fb?sessionId=7f48b72628e370cf',
      '/v1/rpc/fail?sessionId=7f48b72628e370cf',
    ]);
  });

  describe('redirects', () => {
    let elsewhere: BridgeServer;

    beforeEach(async () => {
      elsewhere = await startBridgeServer();
    });

    afterEach(async () => {
      await elsewhere.close();
    });

    function redirect(): Reply {
      return { status: 307, headers: { Location: `http://127.0.0.1:${elsewhere.port}/stolen` } };
    }

    it('rejects an RPC redirect and sends the body nowhere else', async () => {
      server.route('POST /v1/rpc/', redirect);
      const pi = start();

      await expect(pi.core.bridgeRpc('secret', { x: 1 }, 1000)).rejects.toThrow('fetch failed');
      expect([server.log(), elsewhere.requests]).toStrictEqual([['POST /v1/rpc/secret'], []]);
    });

    it('does not follow an event redirect', async () => {
      server.route('POST /v1/events', redirect);
      const pi = start();
      await pi.emit('session_start', { reason: 'startup' });
      await server.waitFor((request) => request.url.startsWith('/v1/inbox'));
      await pi.emit('agent_start');
      await server.waitFor((request) => request.url === '/v1/events');
      await vi.waitFor(() => {
        expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', expect.any(String));
      });
      await pi.emit('session_shutdown', { reason: 'quit' });
      fake = undefined;

      expect(elsewhere.requests).toStrictEqual([]);
    });
  });
});
