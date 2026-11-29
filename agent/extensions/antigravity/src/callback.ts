import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { PROVIDER_ID, PROVIDER_NAME } from './meta.ts';

export const CALLBACK_PATH = '/oauth-callback';
/** The listener binds IPv4 loopback only, never a public interface. */
export const LOOPBACK_HOST = '127.0.0.1';
/** Fixed port of the Antigravity desktop client's registered redirect. */
export const CALLBACK_PORT = 51_121;
/** The redirect the Antigravity desktop client expects. Browsers resolve `localhost` to loopback. */
export const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}${CALLBACK_PATH}`;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_METHOD_NOT_ALLOWED = 405;
const HTTP_GONE = 410;

export type CallbackResult = {
  readonly code: string | undefined;
  readonly state: string | undefined;
  readonly error: string | undefined;
};
export type CallbackHandler = (request: IncomingMessage, response: ServerResponse) => void;
export type Listener = { readonly port: number; readonly close: () => void };

function page(text: string): string {
  return `<!doctype html><meta charset="utf-8"><title>${PROVIDER_NAME}</title><p>${text}</p>`;
}

function readResult(url: URL): CallbackResult {
  return {
    code: url.searchParams.get('code') ?? undefined,
    state: url.searchParams.get('state') ?? undefined,
    error: url.searchParams.get('error') ?? undefined,
  };
}

function reply(response: ServerResponse, result: CallbackResult): void {
  const ok = result.error === undefined && result.code !== undefined;
  response
    .writeHead(ok ? HTTP_OK : HTTP_BAD_REQUEST, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(
      page(
        ok
          ? 'Signed in. You can close this tab and return to pi.'
          : 'Sign-in failed. Return to pi.',
      ),
    );
}

/** Parses a request target; a malformed one (bad host, port or encoding) gives `undefined`. */
function parseTarget(target: string | undefined): URL | undefined {
  const base = `http://${LOOPBACK_HOST}`;
  return URL.canParse(target ?? '/', base) ? new URL(target ?? '/', base) : undefined;
}

/** Constant-time comparison, so the listener does not leak how much of a guessed state matched. */
export function sameState(received: string | undefined, expected: string): boolean {
  if (received === undefined) {
    return false;
  }
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function refuse(response: ServerResponse, status: number, text?: string): void {
  if (text === undefined) {
    response.writeHead(status).end();
    return;
  }
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(page(text));
}

/**
 * The request handler of the loopback server. Only `GET /oauth-callback` carrying this login's
 * `state` is delivered, and only the first such request counts; later ones get 410. A malformed
 * target gets 400. A request with a missing or wrong `state` gets 400 and is ignored: it neither
 * uses up the listener nor ends the login, so a stray or forged request cannot abort the sign-in.
 * Pure of sockets, so tests call it directly.
 */
export function createCallbackHandler(
  expectedState: string,
  onResult: (result: CallbackResult) => void,
): CallbackHandler {
  let used = false;
  return (request, response) => {
    const url = parseTarget(request.url);
    if (url === undefined) {
      refuse(response, HTTP_BAD_REQUEST);
    } else if (url.pathname !== CALLBACK_PATH) {
      refuse(response, HTTP_NOT_FOUND);
    } else if (request.method !== 'GET') {
      refuse(response, HTTP_METHOD_NOT_ALLOWED);
    } else if (used) {
      refuse(response, HTTP_GONE);
    } else if (sameState(url.searchParams.get('state') ?? undefined, expectedState)) {
      used = true;
      const result = readResult(url);
      reply(response, result);
      onResult(result);
    } else {
      refuse(
        response,
        HTTP_BAD_REQUEST,
        'This link is not from the current sign-in. Return to pi.',
      );
    }
  };
}

function listenError(error: unknown, port: number): Error {
  if (error instanceof Error && 'code' in error && error.code === 'EADDRINUSE') {
    return new Error(
      `${PROVIDER_ID}: port ${port} is in use (another login running?); close it and run /login ${PROVIDER_ID} again`,
      { cause: error },
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Real loopback server on 127.0.0.1, port 51121 so it matches `REDIRECT_URI`. `port` exists for
 * tests only.
 */
export async function listenLoopback(
  handler: CallbackHandler,
  port: number = CALLBACK_PORT,
): Promise<Listener> {
  const server = createServer(handler);
  // oxlint-disable-next-line promise/avoid-new -- `listen` reports through events, not a promise
  await new Promise<void>((resolve, reject) => {
    // Kept for the server's lifetime: a later error must not crash pi; rejecting again is a no-op.
    server.on('error', (error: unknown) => {
      reject(listenError(error, port));
    });
    server.listen(port, LOOPBACK_HOST, resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error(`${PROVIDER_ID}: could not open the loopback callback server`);
  }
  return {
    port: address.port,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
