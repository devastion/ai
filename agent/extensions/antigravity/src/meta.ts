export const PROVIDER_ID = 'antigravity';
export const PROVIDER_NAME = 'Google Antigravity';
/** Not one of pi's built-in APIs: this extension is the only implementation of it. */
export const API_ID = 'antigravity-cloud-code-assist';
export const VERSION = '0.1.0';
export const USER_AGENT = `pi-bolt-antigravity/${VERSION}`;
export const DEFAULT_BASE_URL = 'https://cloudcode-pa.googleapis.com';
export const LOGIN_COMMAND = `/login ${PROVIDER_ID}`;
export const NOT_LOGGED_IN = `${PROVIDER_ID}: not logged in; run ${LOGIN_COMMAND}`;
export const SESSION_EXPIRED = `${PROVIDER_ID}: session expired; run ${LOGIN_COMMAND}`;

/** Shown at login and in the README. Antigravity is Google's own app; pi is not, even with its OAuth client. */
export const TOS_WARNING =
  "antigravity: this uses a private Google endpoint (Cloud Code Assist) from a third-party program, by default under the Antigravity desktop app's OAuth client. " +
  'It is not an offering for tools like pi, may break without notice, and may violate the Google ' +
  'terms of service. Google can restrict or disable the account you sign in with. Use an account you can lose.';
