import type { Kind } from '../types.ts';

export const NTFY_TIMEOUT_MS = 5000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const LAST_PLAIN_CHAR = 126;
const FIRST_PLAIN_CHAR = 32;

/** `https://` only, except `http://localhost` and `http://127.0.0.1`. */
export function isAllowedUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:') {
    return true;
  }
  return parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname);
}

/**
 * HTTP header values must be Latin-1. ntfy reads RFC 2047 `=?UTF-8?B?…?=` words, so anything
 * outside printable ASCII goes out in that form instead of making `fetch` throw.
 */
export function headerValue(text: string): string {
  let plain = true;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    plain &&= code >= FIRST_PLAIN_CHAR && code <= LAST_PLAIN_CHAR;
  }
  return plain ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

export type NtfyInput = {
  readonly url: string;
  readonly includeSummary: boolean;
  readonly token: string | undefined;
  readonly kind: Kind;
  readonly title: string;
  readonly body: string;
  readonly pushBody: string;
};

export type NtfyRequest = {
  readonly url: string;
  readonly method: 'POST';
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
};

/**
 * The body is the event line only; the summary goes out when `includeSummary` is set.
 * The token comes from the caller, which reads it from `NOTIFY_NTFY_TOKEN`, never from the config.
 * Returns `undefined` for a URL that is not allowed.
 */
export function buildRequest(input: NtfyInput): NtfyRequest | undefined {
  if (!isAllowedUrl(input.url)) {
    return undefined;
  }
  const headers: Record<string, string> = {
    Title: headerValue(input.title),
    Tags: input.kind,
  };
  if (input.token !== undefined && input.token !== '') {
    headers['Authorization'] = `Bearer ${input.token}`;
  }
  return {
    url: input.url,
    method: 'POST',
    headers,
    body: input.includeSummary ? input.body : input.pushBody,
  };
}

export async function sendNtfy(
  request: NtfyRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const response = await fetchImpl(request.url, {
    method: request.method,
    redirect: 'manual',
    headers: request.headers,
    body: request.body,
    signal: AbortSignal.timeout(NTFY_TIMEOUT_MS),
  });
  return response.status;
}
