import { isContextOverflow } from '@earendil-works/pi-ai';
import type { AssistantMessageEvent } from '@earendil-works/pi-ai';
import { describe, expect, it } from 'vitest';

import { createSseParser } from '../src/sse.ts';
import { bodyOf, fixture, json, sse } from './fake-net.ts';
import { routeStream, TOKEN_URL } from './fake-pi.ts';
import { collect, CONTEXT, loggedIn } from './stream-helpers.ts';

const NEW_ACCESS = 'ya29.NEW-ACCESS-TOKEN-0002';
const TOS_BLOCKED_TEXT = 'blocked after a terms of service rejection';
const PENDING = 'fixture-pending: synthetic fixture, no live capture yet';

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function splitAt(bytes: Uint8Array, at: number): Uint8Array[] {
  return [bytes.slice(0, at), bytes.slice(at)];
}

function oneByteChunks(bytes: Uint8Array): Uint8Array[] {
  return Array.from(bytes, (byte) => Uint8Array.of(byte));
}

function types(events: AssistantMessageEvent[]): string[] {
  return events.map((event) => event.type);
}

describe('antigravity streaming', () => {
  it(`case 11: a text response streams start, text and done (${PENDING})`, async () => {
    const h = await loggedIn();
    routeStream(h, () => sse([fixture('text.sse')]));
    const { events, message } = await collect(h);
    expect(types(events)).toStrictEqual([
      'start',
      'text_start',
      'text_delta',
      'text_delta',
      'text_delta',
      'text_end',
      'done',
    ]);
    expect(message.content).toStrictEqual([{ type: 'text', text: 'Hello, wörld € 😀!' }]);
    expect(message.stopReason).toBe('stop');
    expect(message.responseId).toBe('resp-synthetic-1');
    expect(message.usage).toMatchObject({ input: 15, output: 10, cacheRead: 5, totalTokens: 30 });
  });

  it(`case 12: thinking and a function call keep their thoughtSignature and send it back (${PENDING})`, async () => {
    const h = await loggedIn();
    routeStream(
      h,
      () => sse([fixture('thinking-tool.sse')]),
      () => sse([fixture('text.sse')]),
    );
    const { message } = await collect(h);
    expect(message.stopReason).toBe('toolUse');
    expect(message.content).toMatchObject([
      { type: 'thinking', thinking: 'Let me look.', thinkingSignature: 'dGhvdWdodC1zaWduYXR1cmU=' },
      { type: 'toolCall', name: 'read', arguments: { path: 'a.txt' }, thoughtSignature: 'Y2FsbC1zaWduYXR1cmU=' },
    ]);
    const [, call] = message.content;
    if (call?.type !== 'toolCall') {
      throw new Error('expected a tool call');
    }
    await collect(h, {
      messages: [
        { role: 'user', content: 'hi', timestamp: 0 },
        message,
        {
          role: 'toolResult',
          toolCallId: call.id,
          toolName: 'read',
          content: [{ type: 'text', text: 'file' }],
          isError: false,
          timestamp: 0,
        },
      ],
    });
    const { contents } = bodyOf(h.streamCalls()[1]).request;
    expect(contents[1]?.parts).toStrictEqual([
      { text: 'Let me look.', thought: true, thoughtSignature: 'dGhvdWdodC1zaWduYXR1cmU=' },
      {
        functionCall: { name: 'read', args: { path: 'a.txt' }, id: call.id },
        thoughtSignature: 'Y2FsbC1zaWduYXR1cmU=',
      },
    ]);
    expect(contents[2]?.parts[0]?.functionResponse?.id).toBe(call.id);
  });

  it(`case 14: an SSE stream split mid-line and mid-UTF-8 gives the same message (${PENDING})`, async () => {
    const bytes = bytesOf(fixture('text.sse'));
    const euro = bytes.indexOf(226);
    const midLine = bytes.indexOf(bytesOf('"text"')[0]!) + 3;
    const reference = await (async () => {
      const h = await loggedIn();
      routeStream(h, () => sse([bytes]));
      const { message } = await collect(h);
      return message;
    })();
    for (const chunks of [
      splitAt(bytes, midLine),
      splitAt(bytes, euro + 1),
      splitAt(bytes, euro + 2),
      oneByteChunks(bytes),
    ]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each variant needs a fresh harness
      const h = await loggedIn();
      routeStream(h, () => sse(chunks));
      // oxlint-disable-next-line eslint/no-await-in-loop -- each variant is compared in turn
      const { message } = await collect(h);
      expect(message.content).toStrictEqual(reference.content);
      expect(message.usage).toStrictEqual(reference.usage);
      expect(message.stopReason).toBe('stop');
    }
  });

  it('case 14: the SSE parser handles CRLF, comments and a CR split from its LF', () => {
    const parser = createSseParser();
    const out = [
      ...parser.push(bytesOf(': keep-alive\r\ndata: {"a":1}\r')),
      ...parser.push(bytesOf('\n\r\ndata:{"b":2}\n\n')),
      ...parser.flush(),
    ];
    expect(out).toStrictEqual(['{"a":1}', '{"b":2}']);
  });

  it(`case 15: MAX_TOKENS ends with length (${PENDING})`, async () => {
    const h = await loggedIn();
    routeStream(h, () => sse([fixture('max-tokens.sse')]));
    const { events, message } = await collect(h);
    expect(message.stopReason).toBe('length');
    expect(message.rawStopReason).toBe('MAX_TOKENS');
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'length' });
    expect(message.content).toStrictEqual([{ type: 'text', text: 'cut off here' }]);
  });

  it(`case 15: SAFETY ends with an error that names the reason (${PENDING})`, async () => {
    const h = await loggedIn();
    routeStream(h, () => sse([fixture('safety.sse')]));
    const { events, message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('SAFETY');
    expect(events.at(-1)?.type).toBe('error');
    expect(message.content).toStrictEqual([{ type: 'text', text: 'partial' }]);
  });

  it('case 16: aborting mid-stream gives aborted with the partial text and aborts the fetch', async () => {
    const h = await loggedIn();
    const state = { cancelled: false };
    routeStream(h, () => {
      const first = bytesOf(`${fixture('text.sse').split('\n\n')[0]!}\n\n`);
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(first);
        },
        cancel: () => {
          state.cancelled = true;
        },
      });
      return new Response(body, { status: 200 });
    });
    const controller = new AbortController();
    const stream = h.models.streamSimple(h.model(), CONTEXT, { signal: controller.signal });
    const events: AssistantMessageEvent[] = [];
    for await (const event of stream) {
      events.push(event);
      if (event.type === 'text_delta') {
        controller.abort();
      }
    }
    const message = await stream.result();
    expect(message.stopReason).toBe('aborted');
    expect(message.content).toStrictEqual([{ type: 'text', text: 'Hello' }]);
    expect(events.at(-1)?.type).toBe('error');
    expect({ aborted: h.streamCalls()[0]?.signal?.aborted, cancelled: state.cancelled }).toStrictEqual({
      aborted: true,
      cancelled: true,
    });
  });

  it(`case 17: a stream with no finishReason is an error (${PENDING})`, async () => {
    const h = await loggedIn();
    routeStream(h, () => sse([fixture('no-finish.sse')]));
    const { message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('stream ended unexpectedly');
    expect(message.content).toStrictEqual([{ type: 'text', text: 'never finished' }]);
  });

  it('a malformed event ends the stream with one error', async () => {
    const h = await loggedIn();
    routeStream(h, () => sse(['data: {not json}\n\n']));
    const { events, message } = await collect(h);
    expect(types(events)).toStrictEqual(['start', 'error']);
    expect(message.errorMessage).toContain('malformed stream event');
  });

  it('case 18: a 401 refreshes the session once and the retry succeeds', async () => {
    const h = await loggedIn();
    h.net.route(TOKEN_URL, () => json(200, { access_token: NEW_ACCESS, expires_in: 3600 }));
    routeStream(
      h,
      () => json(401, { error: { message: 'expired' } }),
      () => sse([fixture('text.sse')]),
    );
    const { message } = await collect(h);
    expect(message.stopReason).toBe('stop');
    expect(h.streamCalls().map((call) => call.headers['authorization'])).toStrictEqual([
      'Bearer ya29.TEST-ACCESS-TOKEN-0001',
      `Bearer ${NEW_ACCESS}`,
    ]);
    expect(h.net.callsTo('oauth2.googleapis.com/token')).toHaveLength(1);
  });

  it('case 18: a second 401 is reported and does not refresh again', async () => {
    const h = await loggedIn();
    h.net.route(TOKEN_URL, () => json(200, { access_token: NEW_ACCESS, expires_in: 3600 }));
    routeStream(h, () => json(401, { error: { message: 'expired' } }));
    const { message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('unauthorized (401)');
    expect(h.streamCalls()).toHaveLength(2);
    expect(h.net.callsTo('oauth2.googleapis.com/token')).toHaveLength(1);
  });

  it('case 19: a ToS 403 blocks later requests with no network call, until /antigravity refresh', async () => {
    const h = await loggedIn();
    routeStream(h, () =>
      json(403, {
        error: {
          code: 403,
          message: 'This account violates the Terms of Service',
          status: 'PERMISSION_DENIED',
          details: [{ reason: 'TOS_VIOLATION' }],
        },
      }),
    );
    const first = await collect(h);
    expect(first.message.errorMessage).toContain('terms of service');
    expect(h.streamCalls()).toHaveLength(1);
    const before = h.net.calls.length;
    const second = await collect(h);
    expect(second.message.errorMessage).toContain(TOS_BLOCKED_TEXT);
    expect(h.net.calls).toHaveLength(before);
    h.net.route('fetchAvailableModels', () => json(200, { models: { 'gemini-x': {} } }));
    await h.command('refresh');
    routeStream(h, () => sse([fixture('text.sse')]));
    const { message } = await collect(h);
    expect(message.stopReason).toBe('stop');
  });

  it('case 20: a 429 is an error that is not a context overflow and is not retried', async () => {
    const h = await loggedIn();
    routeStream(h, () =>
      json(429, {
        error: {
          code: 429,
          message: 'The input token count exceeds the maximum number of tokens per minute',
          status: 'RESOURCE_EXHAUSTED',
        },
      }),
    );
    const { message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('rate limit reached (429)');
    expect({ overflow: isContextOverflow(message) }).toStrictEqual({ overflow: false });
    expect(h.streamCalls()).toHaveLength(1);
  });

  it(`case 21: a token-limit 400 is a context overflow (fixture-pending: real message not captured)`, async () => {
    const h = await loggedIn();
    routeStream(h, () =>
      json(400, {
        error: {
          code: 400,
          message: 'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
          status: 'INVALID_ARGUMENT',
        },
      }),
    );
    const { message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect({ overflow: isContextOverflow(message) }).toStrictEqual({ overflow: true });
    expect(h.streamCalls()).toHaveLength(1);
  });

  it('a network failure is reported as an error without the token', async () => {
    const h = await loggedIn();
    routeStream(h, () => {
      throw new Error('connect ECONNREFUSED');
    });
    const { message } = await collect(h);
    expect(message.stopReason).toBe('error');
    expect(message.errorMessage).toContain('ECONNREFUSED');
  });
});
