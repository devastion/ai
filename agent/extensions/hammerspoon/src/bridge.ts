import { request as httpRequest } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import type { Config, QueuedEvent, Session } from './types.ts';

const DEFAULT_TIMEOUT_MS = 2000;
const MAX_PORT = 65_535;
const HTTP_OK = 200;
const HTTP_REDIRECT = 300;
const HTTP_CLIENT_ERROR = 400;
const HTTP_NO_CONTENT = 204;
const HTTP_RESET_CONTENT = 205;

function auth(c: Config): string {
  return `Basic ${Buffer.from(`pi:${c.token}`).toString('base64')}`;
}

/**
 * Largest body the client discards after a status-only request (registration, event, DELETE). The
 * bytes are dropped as they arrive; a longer body closes the connection. Not in the source.
 */
export const MAX_DISCARDED_BYTES = 65_536;

/** Drops a status-only body without buffering it, and closes the socket past the limit. */
function discardBody(res: IncomingMessage): void {
  let size = 0;
  res.on('data', (chunk: Buffer) => {
    size += chunk.byteLength;
    if (size > MAX_DISCARDED_BYTES) {
      res.destroy();
    }
  });
  res.on('error', () => {
    // The status is already known; a body cut short does not change it.
  });
  res.resume();
}

/** Sends one request and resolves with the 2xx response stream. Every request carries the same two headers. */
async function send(
  c: Config,
  path: string,
  init: RequestInit,
  timeout: number,
): Promise<{ res: IncomingMessage; status: number }> {
  if (!Number.isInteger(c.port) || c.port < 1 || c.port > MAX_PORT || !path.startsWith('/')) {
    throw new Error('invalid bridge endpoint');
  }
  const body =
    init.body === null || init.body === undefined
      ? undefined
      : Buffer.from(await new Response(init.body).arrayBuffer());
  // Node's callback-based HTTP API needs a promise adapter.
  // oxlint-disable-next-line promise/avoid-new
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: c.port,
        path,
        method: init.method ?? 'GET',
        headers: { Authorization: auth(c), 'Content-Type': 'application/json' },
        signal: init.signal ?? AbortSignal.timeout(timeout),
        // Never inherit the global agent, which can be configured to use an environment proxy.
        agent: false,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status < HTTP_OK || status >= HTTP_REDIRECT) {
          discardBody(res);
          reject(
            new Error(
              status >= HTTP_REDIRECT && status < HTTP_CLIENT_ERROR
                ? 'fetch failed'
                : `bridge HTTP ${status}`,
            ),
          );
        } else {
          resolve({ res, status });
        }
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

function makeResponse(res: IncomingMessage, status: number, method: string | undefined): Response {
  const headers = new Headers();
  for (const [name, value] of Object.entries(res.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(name, item);
      }
    } else if (value !== undefined) {
      headers.append(name, value);
    }
  }
  const noBody = status === HTTP_NO_CONTENT || status === HTTP_RESET_CONTENT || method === 'HEAD';
  if (noBody) {
    discardBody(res);
  }
  return new Response(noBody ? null : Readable.toWeb(res), {
    status,
    statusText: res.statusMessage ?? '',
    headers,
  });
}

/** One request to the local bridge, returning a web `Response` whose body the caller reads. */
export async function request(
  c: Config,
  path: string,
  init: RequestInit = {},
  timeout = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const { res, status } = await send(c, path, init, timeout);
  return makeResponse(res, status, init.method);
}

/**
 * One request whose body nobody reads: resolves with the 2xx status once the headers arrive. The
 * body is discarded, at most `MAX_DISCARDED_BYTES`, so it is never buffered.
 */
export async function requestStatus(
  c: Config,
  path: string,
  init: RequestInit = {},
  timeout = DEFAULT_TIMEOUT_MS,
): Promise<number> {
  const { res, status } = await send(c, path, init, timeout);
  discardBody(res);
  return status;
}

/**
 * Largest bridge response body the client reads: inbox batches and RPC results are small JSON.
 * Not in the source, which read any size. A larger body is cancelled, which closes the socket.
 */
export const MAX_RESPONSE_BYTES = 1_048_576;

function tooLarge(): Error {
  return new Error('bridge response too large');
}

/** Reads the body as UTF-8 text, at most `MAX_RESPONSE_BYTES`. The error never holds body bytes. */
async function readCappedText(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const reader = response.body?.getReader();
  if (!reader) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const result = await reader.read();
    if (result.done) {
      break;
    }
    // The body stream is typed `any`; Node's web stream of a socket yields `Uint8Array` chunks.
    const chunk: unknown = result.value;
    if (!(chunk instanceof Uint8Array)) {
      await reader.cancel();
      throw new TypeError('invalid bridge response');
    }
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  // Like `Response.json()`: UTF-8, a leading BOM dropped, bad bytes replaced.
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Parses a bridge response body as JSON. Neither error message holds body bytes. */
export async function readBridgeJson(response: Response): Promise<unknown> {
  const text = await readCappedText(response);
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new SyntaxError('invalid bridge JSON response', { cause: error });
    }
    throw error;
  }
}

export async function registerSession(c: Config, session: Session): Promise<void> {
  await requestStatus(c, '/v1/sessions', { method: 'POST', body: JSON.stringify(session) });
}

/** Long-polls the inbox. `signal` replaces the default timeout, as in the source. */
export function pollInbox(c: Config, sessionId: string, signal: AbortSignal): Promise<Response> {
  return request(c, `/v1/inbox?sessionId=${encodeURIComponent(sessionId)}&wait=25`, {
    signal,
  });
}

/** Removes the session from the bridge. Best effort: failures are ignored. */
export async function deleteSession(c: Config, sessionId: string, timeout: number): Promise<void> {
  try {
    await requestStatus(
      c,
      `/v1/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
      timeout,
    );
  } catch {
    // Best effort on shutdown: nothing is left to retry with.
  }
}

/** Posts one queued event; builds its data only now, at send time. */
export async function postEvent(c: Config, item: QueuedEvent): Promise<void> {
  await requestStatus(c, '/v1/events', {
    method: 'POST',
    body: JSON.stringify({
      sessionId: item.sessionId,
      type: item.type,
      ts: item.ts,
      data: item.data?.(),
    }),
  });
}
