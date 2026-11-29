import { isRecord } from '@devastion/pi-lib';
import type { FetchFunction } from '@earendil-works/pi-ai';

import { classifyHttpError, scrubSecrets } from './errors.ts';
import { callJson } from './http.ts';
import { PROVIDER_ID, SESSION_EXPIRED, USER_AGENT } from './meta.ts';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
/**
 * The scopes the Antigravity desktop client requests, in its order. `cloud-platform` covers Cloud
 * Code Assist; `userinfo.email` lets `/antigravity` show the account e-mail.
 */
export const SCOPES: readonly string[] = [
  'https://www.googleapis.com/auth/aicode',
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/cclog',
  'https://www.googleapis.com/auth/experimentsandconfigs',
];
const VERIFIER_BYTES = 32;
const MS_PER_SECOND = 1000;

export function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** PKCE S256 pair from Web Crypto. */
export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(VERIFIER_BYTES)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export type HttpDeps = { readonly fetch: FetchFunction; readonly now: () => number };

export type Tokens = { access: string; refresh: string | undefined; expires: number };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function sendTokenRequest(
  deps: HttpDeps,
  form: Record<string, string>,
  secrets: readonly string[],
  signal: AbortSignal | undefined,
): Promise<Response> {
  try {
    return await deps.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
      body: new URLSearchParams(form).toString(),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error: unknown) {
    if (signal?.aborted === true) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${PROVIDER_ID}: network error: ${scrubSecrets(reason, secrets)}`, {
      cause: error,
    });
  }
}

export async function tokenRequest(
  deps: HttpDeps,
  form: Record<string, string>,
  secrets: readonly string[],
  signal: AbortSignal | undefined,
): Promise<Tokens> {
  const response = await sendTokenRequest(deps, form, secrets, signal);
  const text = await response.text();
  const body = parseJson(text);
  if (!response.ok) {
    if (isRecord(body) && body['error'] === 'invalid_grant') {
      throw new Error(SESSION_EXPIRED);
    }
    throw new Error(classifyHttpError(response.status, scrubSecrets(text, secrets)).message);
  }
  if (
    !isRecord(body) ||
    typeof body['access_token'] !== 'string' ||
    typeof body['expires_in'] !== 'number'
  ) {
    throw new Error(`${PROVIDER_ID}: token endpoint returned an unexpected response`);
  }
  return {
    access: body['access_token'],
    refresh: typeof body['refresh_token'] === 'string' ? body['refresh_token'] : undefined,
    expires: deps.now() + body['expires_in'] * MS_PER_SECOND,
  };
}

export async function readEmail(
  deps: HttpDeps,
  token: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const info = await callJson({
    fetch: deps.fetch,
    url: USERINFO_URL,
    token,
    method: 'GET',
    signal,
  });
  return isRecord(info) && typeof info['email'] === 'string' ? info['email'] : undefined;
}

export function authorizationUrl(
  client: string,
  redirectUri: string,
  state: string,
  challenge: string,
): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: client,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    prompt: 'consent',
  }).toString();
  return url.href;
}
