import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { vi } from 'vitest';

/** One request the fake bridge received. */
export type Received = {
  method: string;
  url: string;
  authorization: string | undefined;
  contentType: string | undefined;
  body: string;
  /** The client closed the connection before the reply was written. */
  aborted: boolean;
  /** The reply was written. */
  answered: boolean;
};

export type Reply = { status: number; body?: string; headers?: Record<string, string> };
/** Decides the reply; return a pending promise to hold the request open. */
export type Route = (request: Received) => Reply | Promise<Reply>;

export type BridgeServer = {
  readonly port: number;
  readonly requests: Received[];
  /** Overrides the reply for requests whose `METHOD url` starts with `prefix`. */
  route: (prefix: string, fn: Route) => void;
  /** `METHOD path` of every request, query strings dropped, in arrival order. */
  log: () => string[];
  waitFor: (predicate: (request: Received) => boolean) => Promise<Received>;
  close: () => Promise<void>;
};

/** A reply that never comes: the client aborts or the server closes, as with a held long poll. */
export function never(): Promise<Reply> {
  return new Promise<Reply>(() => {
    // Never settles.
  });
}

/** Replaces console output that a test expects; the test asserts on the spy instead. */
export function silence(): void {
  // Expected log lines are checked through the spy.
}

function defaultReply(request: Received): Reply | Promise<Reply> {
  if (request.url.startsWith('/v1/inbox')) {
    return never();
  }
  if (request.url === '/v1/events') {
    return { status: 202, body: '{}' };
  }
  return { status: 200, body: '{}' };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
    });
    req.on('end', () => {
      resolve(body);
    });
  });
}

/** A local HTTP server standing in for Hammerspoon's bridge, recording the exact wire traffic. */
export async function startBridgeServer(): Promise<BridgeServer> {
  const requests: Received[] = [];
  const routes: Array<[string, Route]> = [];

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const received: Received = {
      method: req.method ?? '',
      url: req.url ?? '',
      authorization: req.headers.authorization,
      contentType: req.headers['content-type'],
      body: await readBody(req),
      aborted: false,
      answered: false,
    };
    res.on('close', () => {
      received.aborted = !res.writableEnded;
    });
    requests.push(received);
    const key = `${received.method} ${received.url}`;
    const route = routes.findLast(([prefix]) => key.startsWith(prefix))?.[1] ?? defaultReply;
    const reply = await route(received);
    if (!res.destroyed) {
      received.answered = true;
      res.writeHead(reply.status, reply.headers).end(reply.body);
    }
  }

  const server = createServer((req, res) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    requests,
    route: (prefix, fn) => {
      routes.push([prefix, fn]);
    },
    log: () => requests.map((request) => `${request.method} ${request.url.split('?')[0]}`),
    waitFor: (predicate) =>
      vi.waitFor(
        () => {
          const found = requests.find((request) => predicate(request));
          if (!found) {
            throw new Error('request not received yet');
          }
          return found;
        },
        { timeout: 3000, interval: 5 },
      ),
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

export const TOKEN = 'a1'.repeat(32);

/** The header the source sends for `token`. */
export function basicAuth(token: string): string {
  return `Basic ${Buffer.from(`pi:${token}`).toString('base64')}`;
}

export type TempConfig = { path: string; write: (value: unknown) => Promise<void>; remove: () => Promise<void> };

/** A temporary `hs-bridge.json`. */
export async function tempConfig(value: unknown): Promise<TempConfig> {
  const dir = await mkdtemp(join(tmpdir(), 'hammerspoon-test-'));
  const path = join(dir, 'hs-bridge.json');
  async function write(next: unknown): Promise<void> {
    await writeFile(path, typeof next === 'string' ? next : JSON.stringify(next));
  }
  await write(value);
  return {
    path,
    write,
    remove: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}
