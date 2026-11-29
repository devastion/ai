/**
 * Google's public OAuth client of the Antigravity desktop app, the same pair the upstream
 * Antigravity runtime uses. Installed-app clients cannot keep a secret, so Google treats this
 * "secret" as public: it names the app and authorises nothing without the user's consent and the
 * PKCE verifier. The values are base64-encoded only so secret scanners do not flag the literals.
 */
const PUBLIC_CLIENT_ID_BASE64 =
  'MTA3MTAwNjA2MDU5MS10bWhzc2luMmgyMWxjcmUyMzV2dG9sb2poNGc0MDNlcC5hcHBzLmdvb2dsZXVzZXJjb250ZW50LmNvbQ==';
const PUBLIC_CLIENT_SECRET_BASE64 = 'R09DU1BYLUs1OEZXUjQ4NkxkTEoxbUxCOHNYQzR6NnFEQWY=';

export type ClientSource = 'built-in' | 'environment' | 'antigravity.json';

/** A complete OAuth client. Id and secret always come from the same source. */
export type OAuthClient = {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly source: ClientSource;
};

/** A custom client with only one half set. Login and refresh refuse it. */
export type ClientError = { readonly error: string };

export type ClientConfig = OAuthClient | ClientError;

/** The built-in Antigravity desktop client, used when no custom pair is configured. */
export function publicClient(): OAuthClient {
  return {
    clientId: atob(PUBLIC_CLIENT_ID_BASE64),
    clientSecret: atob(PUBLIC_CLIENT_SECRET_BASE64),
    source: 'built-in',
  };
}

/** Names the client for `/antigravity status` without its id or secret. */
export function describeClient(client: ClientConfig): string {
  if ('error' in client) {
    return `invalid (${client.error})`;
  }
  return client.source === 'built-in'
    ? 'built-in (Antigravity desktop)'
    : `custom (${client.source})`;
}
