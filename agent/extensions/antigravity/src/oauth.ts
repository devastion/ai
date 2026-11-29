import type {
  FetchFunction,
  OAuthAuth,
  OAuthCredential,
  ProviderAuthInteraction,
} from '@earendil-works/pi-ai';

import { encodeAuthKey } from './apikey.ts';
import { createCallbackHandler, REDIRECT_URI } from './callback.ts';
import type { CallbackHandler, CallbackResult, Listener } from './callback.ts';
import type { OAuthClient } from './client.ts';
import type { Config, Env } from './config.ts';
import { authorizationUrl, base64url, createPkce, readEmail, tokenRequest } from './google.ts';
import type { Tokens } from './google.ts';
import { PROVIDER_ID, PROVIDER_NAME, TOS_WARNING } from './meta.ts';
import { resolveProject } from './project.ts';
import { LOGIN_TIMEOUT_MS, waitForCode } from './wait.ts';

export { listenLoopback } from './callback.ts';
export type { CallbackHandler, Listener } from './callback.ts';

const STATE_BYTES = 16;

export type OAuthDeps = {
  readonly fetch: FetchFunction;
  readonly config: () => Config;
  readonly env: () => Env;
  readonly now: () => number;
  /** Starts the loopback server on `REDIRECT_URI`'s port. Injected so tests never open a socket. */
  readonly listen: (handler: CallbackHandler) => Promise<Listener>;
  readonly timeoutMs?: number;
  /** Called with every credential `toAuth` or `refresh` sees, for the 401 retry path. */
  readonly onCredential?: (credential: OAuthCredential) => void;
};

/** The configured client pair; a half-set custom pair throws before any network or socket use. */
function requireClient(config: Config): OAuthClient {
  if ('error' in config.client) {
    throw new Error(config.client.error);
  }
  return config.client;
}

type Authorization = {
  readonly listener: Listener;
  readonly callback: Promise<CallbackResult>;
};

/** Starts the loopback server; the returned promise settles with the first callback for `state`. */
async function startServer(deps: OAuthDeps, state: string): Promise<Authorization> {
  let deliver: ((result: CallbackResult) => void) | undefined;
  // oxlint-disable-next-line promise/avoid-new -- the handler delivers the result later
  const callback = new Promise<CallbackResult>((resolve) => {
    deliver = resolve;
  });
  const listener = await deps.listen(
    createCallbackHandler(state, (result) => {
      deliver?.(result);
    }),
  );
  return { listener, callback };
}

async function exchangeCode(
  deps: OAuthDeps,
  input: { client: OAuthClient; code: string; verifier: string; signal: AbortSignal },
): Promise<Tokens & { refresh: string }> {
  const { client } = input;
  const tokens = await tokenRequest(
    deps,
    {
      grant_type: 'authorization_code',
      code: input.code,
      redirect_uri: REDIRECT_URI,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code_verifier: input.verifier,
    },
    [client.clientSecret, input.verifier, input.code],
    input.signal,
  );
  if (tokens.refresh === undefined) {
    throw new Error(
      `${PROVIDER_ID}: Google returned no refresh token; revoke access for this app and sign in again`,
    );
  }
  return { ...tokens, refresh: tokens.refresh };
}

async function finishLogin(
  deps: OAuthDeps,
  tokens: Tokens & { refresh: string },
  signal: AbortSignal,
): Promise<OAuthCredential> {
  const config = deps.config();
  const projectId = await resolveProject({
    fetch: deps.fetch,
    baseUrl: config.baseUrl,
    token: tokens.access,
    signal,
    configured: config.projectId,
    fromEnv: deps.env()['ANTIGRAVITY_PROJECT_ID'],
    stored: undefined,
  });
  const email = await readEmail(deps, tokens.access, signal);
  return {
    type: 'oauth',
    access: tokens.access,
    refresh: tokens.refresh,
    expires: tokens.expires,
    projectId,
    ...(email === undefined ? {} : { email }),
  };
}

async function login(
  deps: OAuthDeps,
  interaction: ProviderAuthInteraction,
): Promise<OAuthCredential> {
  const client = requireClient(deps.config());
  interaction.notify({ type: 'info', message: TOS_WARNING });
  const pkce = await createPkce();
  const state = base64url(crypto.getRandomValues(new Uint8Array(STATE_BYTES)));
  const { listener, callback } = await startServer(deps, state);
  try {
    interaction.notify({
      type: 'auth_url',
      url: authorizationUrl(client.clientId, REDIRECT_URI, state, pkce.challenge),
      instructions: 'Sign in with the Google account you want to use.',
    });
    const code = await waitForCode({
      interaction,
      state,
      callback,
      timeoutMs: deps.timeoutMs ?? LOGIN_TIMEOUT_MS,
    });
    // The same pair that built the authorization URL redeems the code.
    const tokens = await exchangeCode(deps, {
      client,
      code,
      verifier: pkce.verifier,
      signal: interaction.signal,
    });
    const credential = await finishLogin(deps, tokens, interaction.signal);
    deps.onCredential?.(credential);
    return credential;
  } finally {
    listener.close();
  }
}

async function refresh(
  deps: OAuthDeps,
  credential: OAuthCredential,
  signal: AbortSignal,
): Promise<OAuthCredential> {
  const client = requireClient(deps.config());
  const tokens = await tokenRequest(
    deps,
    {
      grant_type: 'refresh_token',
      refresh_token: credential.refresh,
      client_id: client.clientId,
      client_secret: client.clientSecret,
    },
    [client.clientSecret, credential.refresh, credential.access],
    signal,
  );
  const next: OAuthCredential = {
    ...credential,
    access: tokens.access,
    refresh: tokens.refresh ?? credential.refresh,
    expires: tokens.expires,
  };
  deps.onCredential?.(next);
  return next;
}

async function toAuth(deps: OAuthDeps, credential: OAuthCredential): Promise<{ apiKey: string }> {
  await Promise.resolve();
  deps.onCredential?.(credential);
  const { projectId, email } = credential;
  return {
    apiKey: encodeAuthKey({
      token: credential.access,
      projectId: typeof projectId === 'string' ? projectId : undefined,
      email: typeof email === 'string' ? email : undefined,
      expires: credential.expires,
    }),
  };
}

/** The OAuth flow for pi's `auth.oauth`: loopback PKCE login, refresh and `toAuth`. */
export function createAntigravityOAuth(deps: OAuthDeps): OAuthAuth {
  return {
    name: PROVIDER_NAME,
    isSubscription: true,
    login: login.bind(undefined, deps),
    refresh: refresh.bind(undefined, deps),
    toAuth: toAuth.bind(undefined, deps),
  };
}
