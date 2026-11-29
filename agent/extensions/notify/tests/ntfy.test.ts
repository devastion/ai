/* oxlint-disable typescript/promise-function-async -- the fetch double returns a pre-resolved promise */
import { describe, expect, it, vi } from 'vitest';

import { buildRequest, headerValue, isAllowedUrl, sendNtfy } from '../src/channels/ntfy.ts';
import type { NtfyInput } from '../src/channels/ntfy.ts';

const input: NtfyInput = {
  url: 'https://ntfy.sh/topic',
  includeSummary: false,
  token: undefined,
  kind: 'done',
  title: 'pi · auth',
  body: 'Done in 3m 05s\nRefactored X.',
  pushBody: 'Done in 3m 05s',
};

function encodedTitle(): string {
  return Buffer.from('pi · auth', 'utf8').toString('base64');
}

describe('buildRequest', () => {
  it('sends the event line only by default', () => {
    expect(buildRequest(input)).toStrictEqual({
      url: 'https://ntfy.sh/topic',
      method: 'POST',
      headers: { Title: `=?UTF-8?B?${encodedTitle()}?=`, Tags: 'done' },
      body: 'Done in 3m 05s',
    });
  });

  it('adds the summary when asked', () => {
    expect(buildRequest({ ...input, includeSummary: true })?.body).toBe('Done in 3m 05s\nRefactored X.');
  });

  it('adds a bearer token', () => {
    expect(buildRequest({ ...input, token: 't' })?.headers['Authorization']).toBe('Bearer t');
    expect(buildRequest({ ...input, token: '' })?.headers['Authorization']).toBeUndefined();
  });

  it('rejects a URL that is not allowed', () => {
    expect(buildRequest({ ...input, url: 'http://example.com/x' })).toBeUndefined();
  });
});

describe('isAllowedUrl', () => {
  it.each([
    ['https://ntfy.sh/topic', true],
    ['http://localhost:8080/topic', true],
    ['http://127.0.0.1/topic', true],
    ['http://example.com/x', false],
    ['http://localhost.evil.com/x', false],
    ['ftp://ntfy.sh/x', false],
    ['not a url', false],
    ['', false],
  ])('%s is %s', (url, expected) => {
    expect(isAllowedUrl(url)).toStrictEqual(expected);
  });
});

describe('headerValue', () => {
  it('keeps printable ASCII and encodes anything else', () => {
    expect(headerValue('pi - auth')).toBe('pi - auth');
    expect(headerValue('pi · auth')).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/u);
  });
});

describe('sendNtfy', () => {
  it('posts the request with a timeout signal', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response('ok')));
    const request = { url: 'https://ntfy.sh/topic', method: 'POST', headers: {}, body: 'b' } as const;
    await sendNtfy(request, fetchMock);
    const [call] = fetchMock.mock.calls;
    expect(call?.[0]).toBe('https://ntfy.sh/topic');
    expect(call?.[1]).toMatchObject({ method: 'POST', body: 'b' });
    expect(call?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
