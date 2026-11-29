/* oxlint-disable typescript/explicit-function-return-type, typescript/explicit-module-boundary-types -- test doubles; return types are inferred */
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

import type { AuthEvent, AuthPrompt, ProviderAuthInteraction } from '@earendil-works/pi-ai';

import { CALLBACK_PORT } from '../src/callback.ts';
import type { Envelope } from '../src/convert.ts';
import type { CallbackHandler, Listener } from '../src/oauth.ts';

export const STREAM_PATH = ':streamGenerateContent';
const FIXTURES = join(import.meta.dirname, 'fixtures');

export function fixture(name: string): string {
  return readFileSync(join(FIXTURES, name), 'utf8');
}

export type Call = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal | undefined;
};
export type Responder = (call: Call) => Response | Promise<Response>;

export function json(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

/** A streaming response whose body is the given chunks, in order. */
export function sse(chunks: ReadonlyArray<string | Uint8Array>, status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}

/** The parsed JSON body of a recorded call. */
export function bodyOf(call: Call | undefined): Envelope {
  return JSON.parse(call?.body ?? 'null') as Envelope;
}

/** A fetch that serves only the routes it was given; any other call throws. */
export function createFakeFetch() {
  const routes: Array<{ match: string; responders: Responder[]; used: number }> = [];
  const calls: Call[] = [];
  async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = input instanceof Request ? input.url : String(input);
    const call: Call = {
      url,
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? init.body : '',
      signal: init?.signal ?? undefined,
    };
    calls.push(call);
    const route = routes.find((item) => url.includes(item.match));
    if (route === undefined) {
      throw new Error(`unexpected network call: ${url}`);
    }
    const responder = route.responders[Math.min(route.used, route.responders.length - 1)]!;
    route.used += 1;
    const response = await responder(call);
    return response;
  }
  return {
    fetch: fakeFetch,
    calls,
    /** Later routes win. Responders are used in order; the last one repeats. */
    route: (match: string, ...responders: Responder[]) => {
      routes.unshift({ match, responders, used: 0 });
    },
    callsTo: (match: string): Call[] => calls.filter((call) => call.url.includes(match)),
  };
}

/** A loopback listener that opens no socket; `deliver` plays the browser redirect. */
export function createFakeListener() {
  let handler: CallbackHandler | undefined;
  const state = { opened: 0, closed: 0, port: CALLBACK_PORT };
  const listener: Listener = {
    port: state.port,
    close: () => {
      state.closed += 1;
    },
  };
  return {
    state,
    listen: async (next: CallbackHandler): Promise<Listener> => {
      await Promise.resolve();
      state.opened += 1;
      handler = next;
      return listener;
    },
    /** Plays one request to the listener and returns the HTTP status it answered with. */
    deliver: (search: string, method = 'GET'): number | undefined => {
      let status: number | undefined;
      const response = {
        writeHead: (code: number) => {
          status = code;
          return response;
        },
        end: () => response,
      };
      handler?.(
        { url: `/oauth-callback${search}`, method } as unknown as IncomingMessage,
        response as unknown as ServerResponse,
      );
      return status;
    },
  };
}

export type FakeInteraction = {
  interaction: ProviderAuthInteraction;
  events: AuthEvent[];
  authUrl: () => URL;
  prompts: AuthPrompt[];
};

/** A login interaction. `prompt` answers the manual-code prompt; by default it never answers. */
export function createInteraction(
  options: {
    signal?: AbortSignal;
    answer?: (authUrl: URL) => string;
  } = {},
): FakeInteraction {
  const events: AuthEvent[] = [];
  const prompts: AuthPrompt[] = [];
  const signal = options.signal ?? new AbortController().signal;
  function authUrl(): URL {
    const event = events.find((item) => item.type === 'auth_url');
    if (event?.type !== 'auth_url') {
      throw new Error('no auth_url event yet');
    }
    return new URL(event.url);
  }
  return {
    events,
    prompts,
    authUrl,
    interaction: {
      signal,
      notify: (event) => {
        events.push(event);
      },
      prompt: async (prompt) => {
        prompts.push(prompt);
        const { answer } = options;
        if (answer !== undefined) {
          await Promise.resolve();
          return answer(authUrl());
        }
        // No answer: wait until the flow cancels this prompt.
        return new Promise<string>((_resolve, reject) => {
          prompt.signal?.addEventListener(
            'abort',
            () => {
              reject(new Error('prompt cancelled'));
            },
            { once: true },
          );
        });
      },
    },
  };
}
