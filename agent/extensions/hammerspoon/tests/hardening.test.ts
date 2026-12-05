import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deleteSession,
  MAX_RESPONSE_BYTES,
  postEvent,
  registerSession,
  request,
  requestStatus,
} from '../src/bridge.ts';
import type { Config, Session } from '../src/types.ts';
import { never, silence, startBridgeServer, TOKEN } from './bridge-server.ts';
import type { BridgeServer } from './bridge-server.ts';
import { createFakePi } from './fake-pi.ts';
import type { FakePi } from './fake-pi.ts';

const SECRET = 'synthetic-response-secret';

type RawServer = { port: number; close: () => Promise<void> };

/** A local server whose handler writes the raw reply, for replies the bridge stand-in cannot make. */
async function startRawServer(handle: (req: IncomingMessage, res: ServerResponse) => void): Promise<RawServer> {
  const server = createServer(handle);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

/** Writes `res` until the client closes the connection; records the close. */
function pumpForever(res: ServerResponse, onClose: () => void): void {
  const chunk = Buffer.alloc(64 * 1024, 'a');
  function pump(): void {
    while (!res.destroyed && res.write(chunk)) {
      // Keep writing until the socket buffer is full.
    }
  }
  res.on('drain', pump);
  res.on('close', onClose);
  pump();
}

const SESSION: Session = {
  sessionId: '7f48b72628e370cf',
  cwd: '/work/project',
  pid: 1,
  titleTag: '7f48',
  startedAt: '2026-01-01T00:00:00.000Z',
};

/** A JSON string literal of exactly `bytes` bytes that holds `SECRET`. */
function jsonOfSize(bytes: number): string {
  return `"${SECRET}${'a'.repeat(bytes - SECRET.length - 2)}"`;
}

describe('bridge response size limit', () => {
  let server: BridgeServer;
  let fakes: FakePi[] = [];

  beforeEach(async () => {
    server = await startBridgeServer();
  });

  afterEach(async () => {
    await Promise.all(
      fakes.map(async (fake) => {
        await fake.emit('session_shutdown', { reason: 'quit' });
      }),
    );
    fakes = [];
    await server.close();
    vi.restoreAllMocks();
  });

  function start(): FakePi {
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: server.port, token: TOKEN }) });
    fakes.push(fake);
    return fake;
  }

  it('reads an RPC result of exactly the limit', async () => {
    server.route('POST /v1/rpc/', () => ({ status: 200, body: jsonOfSize(MAX_RESPONSE_BYTES) }));
    const result = await start().core.bridgeRpc<string>('big', {}, 2000);

    expect([result.length, result.startsWith(SECRET)]).toStrictEqual([MAX_RESPONSE_BYTES - 2, true]);
  });

  it('rejects an RPC result by its declared Content-Length before the body arrives', async () => {
    let closed = false;
    const raw = await startRawServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': String(MAX_RESPONSE_BYTES + 1) });
      // Only the start of the declared body is sent, and the reply is held open: a client that
      // waited for the body would time out instead of rejecting by the header.
      res.write(`"${SECRET}`);
      res.on('close', () => {
        closed = true;
      });
    });
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port: raw.port, token: TOKEN }) });
    try {
      const started = Date.now();
      const error: unknown = await fake.core.bridgeRpc('big', {}, 10_000).catch((error_: unknown) => error_);

      expect([String(error), Date.now() - started < 5000]).toStrictEqual(['Error: bridge response too large', true]);

      await vi.waitFor(() => {
        expect(closed).toStrictEqual(true);
      });
    } finally {
      await raw.close();
    }
  });

  it('rejects a chunked RPC result over the limit while reading', async () => {
    server.route('POST /v1/rpc/', () => ({
      status: 200,
      headers: { 'Transfer-Encoding': 'chunked' },
      body: jsonOfSize(MAX_RESPONSE_BYTES + 1),
    }));

    await expect(start().core.bridgeRpc('big', {}, 2000)).rejects.toThrow('bridge response too large');
  });

  it('treats an oversized inbox batch as an outage and does not log its contents', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(silence);
    vi.spyOn(console, 'warn').mockImplementation(silence);
    const handler = vi.fn<(payload: unknown) => void>();
    let polls = 0;
    server.route('GET /v1/inbox', () => {
      polls += 1;
      if (polls > 1) {
        return never();
      }
      const filler = 'x'.repeat(MAX_RESPONSE_BYTES);
      return { status: 200, body: JSON.stringify([{ id: '1', type: 'focus', payload: `${SECRET}${filler}` }]) };
    });
    const pi = start();
    pi.core.registerCommandHandler('focus', handler);
    await pi.emit('session_start', { reason: 'startup' });
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[hs-bridge] unavailable:', 'bridge response too large');
    });

    expect([handler.mock.calls, JSON.stringify(errors.mock.calls).includes(SECRET)]).toStrictEqual([[], false]);
  });

  it('stops reading an endless body and closes the connection', async () => {
    let closed = false;
    const endless = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const chunk = Buffer.alloc(64 * 1024, 'a');
      res.write('"');
      function pump(): void {
        while (!res.destroyed && res.write(chunk)) {
          // Keep writing until the socket buffer is full.
        }
      }
      res.on('drain', pump);
      res.on('close', () => {
        closed = true;
      });
      pump();
    });
    await new Promise<void>((resolve) => {
      endless.listen(0, '127.0.0.1', resolve);
    });
    const { port } = endless.address() as AddressInfo;
    const fake = createFakePi({ loadConfig: () => Promise.resolve({ port, token: TOKEN }) });
    try {
      await expect(fake.core.bridgeRpc('endless', {}, 5000)).rejects.toThrow('bridge response too large');

      await vi.waitFor(() => {
        expect(closed).toStrictEqual(true);
      });
    } finally {
      endless.closeAllConnections();
      await new Promise<void>((resolve) => {
        endless.close(() => {
          resolve();
        });
      });
    }
  });
});

describe('status-only bridge requests', () => {
  const calls: Array<[string, (c: Config) => Promise<void>]> = [
    ['registration', (c) => registerSession(c, SESSION)],
    ['event', (c) => postEvent(c, { sessionId: SESSION.sessionId, type: 'turn_end', ts: SESSION.startedAt })],
    ['DELETE', (c) => deleteSession(c, SESSION.sessionId, 10_000)],
  ];

  it.each(calls)('resolves a %s on an endless 200 body and closes the connection', async (_name, call) => {
    let closed = false;
    const raw = await startRawServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      pumpForever(res, () => {
        closed = true;
      });
    });
    try {
      await call({ port: raw.port, token: TOKEN });
      // Well inside the 2 s request timeout: the discard limit, not the timeout, closes it.
      await vi.waitFor(
        () => {
          expect(closed).toStrictEqual(true);
        },
        { timeout: 1000 },
      );
    } finally {
      await raw.close();
    }
  });

  it('returns the status of an endless acknowledgement without reading it', async () => {
    const raw = await startRawServer((req, res) => {
      req.resume();
      res.writeHead(202);
      pumpForever(res, silence);
    });
    try {
      await expect(
        requestStatus({ port: raw.port, token: TOKEN }, '/v1/events', { method: 'POST' }, 10_000),
      ).resolves.toBe(202);
    } finally {
      await raw.close();
    }
  });

  it('accepts a normal 204 for registration, events and DELETE', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(silence);
    const server = await startBridgeServer();
    server.route('POST /v1/sessions', () => ({ status: 204 }));
    server.route('POST /v1/events', () => ({ status: 204 }));
    server.route('DELETE /v1/sessions/', () => ({ status: 204 }));
    const config = { port: server.port, token: TOKEN };
    const fake = createFakePi({ loadConfig: () => Promise.resolve(config) });
    try {
      await expect(requestStatus(config, '/v1/events', { method: 'POST', body: '{}' })).resolves.toBe(204);

      const response = await request(config, '/v1/events', { method: 'POST', body: '{}' });

      expect([response.status, response.body]).toStrictEqual([204, null]);

      await fake.emit('session_start', { reason: 'startup' });
      await server.waitFor((entry) => entry.url.startsWith('/v1/inbox'));
      await fake.emit('turn_end');
      await server.waitFor((entry) => entry.url === '/v1/events' && entry.body.includes('turn_end'));
      await fake.emit('session_shutdown', { reason: 'quit' });

      expect(server.log()).toStrictEqual([
        'POST /v1/events',
        'POST /v1/events',
        'POST /v1/sessions',
        'GET /v1/inbox',
        'POST /v1/events',
        'DELETE /v1/sessions/7f48b72628e370cf',
      ]);
      expect(errors.mock.calls).toStrictEqual([]);
    } finally {
      await fake.emit('session_shutdown', { reason: 'quit' });
      await server.close();
      vi.restoreAllMocks();
    }
  });
});
