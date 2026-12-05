import { setGlobalProxyFromEnv } from 'node:http';

import { describe, expect, it, vi } from 'vitest';

import { request } from '../src/bridge.ts';
import { readConfig } from '../src/config.ts';
import { basicAuth, never, silence, startBridgeServer, tempConfig, TOKEN } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';

describe('bridge security', () => {
  it('bypasses an environment proxy for authenticated requests', async () => {
    const server = await startBridgeServer();
    const proxy = await startBridgeServer();
    const restoreProxy = setGlobalProxyFromEnv({ http_proxy: `http://127.0.0.1:${proxy.port}`, no_proxy: '' });
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    try {
      await expect(fake.core.bridgeRpc('test', { secret: 'synthetic-body-secret' }, 1000)).resolves.toStrictEqual({});
      expect(server.requests[0]?.authorization).toBe(basicAuth(TOKEN));
      expect(proxy.requests).toStrictEqual([]);
    } finally {
      restoreProxy();
      await server.close();
      await proxy.close();
    }
  });

  it('returns a Response and aborts an outstanding request', async () => {
    const server = await startBridgeServer();
    const config = { port: server.port, token: TOKEN };
    const controller = new AbortController();
    try {
      server.route('GET /response', () => ({ status: 201, headers: { 'X-Test': 'present' }, body: '{"ok":true}' }));
      const response = await request(config, '/response');

      expect(response).toBeInstanceOf(Response);
      expect([response.status, response.ok, response.headers.get('x-test')]).toStrictEqual([201, true, 'present']);
      await expect(response.json()).resolves.toStrictEqual({ ok: true });

      server.route('GET /held', never);
      const pending = request(config, '/held', { signal: controller.signal });
      await server.waitFor((entry) => entry.url === '/held');
      controller.abort();

      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      await server.close();
    }
  });

  it('skips malformed entries without logging their contents or losing later commands', async () => {
    const server = await startBridgeServer();
    const errors = vi.spyOn(console, 'error').mockImplementation(silence);
    const warnings = vi.spyOn(console, 'warn').mockImplementation(silence);
    const handler = vi.fn<(payload: unknown) => void>();
    let polls = 0;
    server.route('GET /v1/inbox', () =>
      ++polls === 1
        ? {
            status: 200,
            body: JSON.stringify([null, { type: { secret: TOKEN } }, { id: '1', type: 'focus', payload: 42 }]),
          }
        : never(),
    );
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    fake.core.registerCommandHandler('focus', handler);
    try {
      await fake.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(handler).toHaveBeenCalledWith(42);
      });

      expect(JSON.stringify([errors.mock.calls, warnings.mock.calls])).not.toContain(TOKEN);
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await server.close();
      vi.restoreAllMocks();
    }
  });

  it('warns about an unknown command type with a fixed line that omits the type', async () => {
    const server = await startBridgeServer();
    const warnings = vi.spyOn(console, 'warn').mockImplementation(silence);
    const secretType = `\u001B]0;synthetic-type-secret-${TOKEN}\u0007\u009B`;
    let polls = 0;
    server.route('GET /v1/inbox', () =>
      ++polls === 1 ? { status: 200, body: JSON.stringify([{ id: '1', type: secretType }]) } : never(),
    );
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    try {
      await fake.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(warnings).toHaveBeenCalledWith('[hs-bridge] unknown command');
      });
      const logged = JSON.stringify(warnings.mock.calls);

      expect(warnings.mock.calls).toStrictEqual([['[hs-bridge] unknown command']]);
      expect(
        ['synthetic-type-secret', TOKEN, '\u001B', '\u0007', '\u009B', ']0;'].map((part) => logged.includes(part)),
      ).toStrictEqual([false, false, false, false, false, false]);
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await server.close();
      vi.restoreAllMocks();
    }
  });

  it('does not log malformed config contents', async () => {
    const file = await tempConfig(`${TOKEN} invalid`);
    const errors = vi.spyOn(console, 'error').mockImplementation(silence);
    const fake = createFakePi({ loadConfig: () => readConfig(file.path) });
    try {
      await fake.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid bridge config JSON');
      });

      expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN.slice(0, 10));
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid bridge config JSON');
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await file.remove();
      vi.restoreAllMocks();
    }
  });

  it('does not log malformed inbox response contents', async () => {
    const server = await startBridgeServer();
    const errors = vi.spyOn(console, 'error').mockImplementation(silence);
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    server.route('GET /v1/inbox', () => ({ status: 200, body: `${TOKEN} invalid` }));
    try {
      await fake.emit('session_start', { reason: 'startup' });
      await vi.waitFor(() => {
        expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid bridge JSON response');
      });

      expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN.slice(0, 10));
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'invalid bridge JSON response');
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await server.close();
      vi.restoreAllMocks();
    }
  });

  it('sanitizes malformed RPC responses', async () => {
    const server = await startBridgeServer();
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    server.route('POST /v1/rpc/', () => ({ status: 200, body: `${TOKEN} invalid` }));
    try {
      await expect(fake.core.bridgeRpc('test', {}, 1000)).rejects.toThrow('invalid bridge JSON response');
    } finally {
      await server.close();
    }
  });

  it('never forwards a synthetic RPC secret or authorization to a redirect listener', async () => {
    const server = await startBridgeServer();
    const listener = await startBridgeServer();
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    server.route('POST /v1/rpc/', () => ({
      status: 307,
      headers: { Location: `http://127.0.0.1:${listener.port}/capture` },
    }));
    try {
      await expect(fake.core.bridgeRpc('test', { secret: 'synthetic-body-secret' }, 1000)).rejects.toThrow(
        'fetch failed',
      );
      expect(server.requests[0]?.authorization).toBe(basicAuth(TOKEN));
      expect(server.requests[0]?.body).toContain('synthetic-body-secret');
      expect(listener.requests).toStrictEqual([]);
    } finally {
      await server.close();
      await listener.close();
    }
  });
});
