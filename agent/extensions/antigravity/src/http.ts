import type { FetchFunction } from '@earendil-works/pi-ai';

import { classifyHttpError, scrubSecrets } from './errors.ts';
import { PROVIDER_ID, USER_AGENT } from './meta.ts';

/** One JSON call with a bearer token. The fetch implementation is always injected. */
export type JsonCall = {
  readonly fetch: FetchFunction;
  readonly url: string;
  readonly token: string;
  readonly method?: 'GET' | 'POST';
  readonly body?: unknown;
  readonly signal?: AbortSignal | undefined;
};

/** Sends the call and returns the parsed JSON. Failures throw a scrubbed, user-facing Error. */
export async function callJson(call: JsonCall): Promise<unknown> {
  const method = call.method ?? 'POST';
  let response: Response;
  try {
    response = await call.fetch(call.url, {
      method,
      headers: {
        Authorization: `Bearer ${call.token}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
      },
      ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
      ...(call.signal === undefined ? {} : { signal: call.signal }),
    });
  } catch (error: unknown) {
    if (call.signal?.aborted === true) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${PROVIDER_ID}: network error: ${scrubSecrets(reason, [call.token])}`, {
      cause: error,
    });
  }
  const text = await response.text();
  if (!response.ok) {
    throw new Error(classifyHttpError(response.status, scrubSecrets(text, [call.token])).message);
  }
  try {
    return JSON.parse(text);
  } catch (error: unknown) {
    throw new Error(`${PROVIDER_ID}: ${new URL(call.url).pathname} returned invalid JSON`, {
      cause: error,
    });
  }
}
