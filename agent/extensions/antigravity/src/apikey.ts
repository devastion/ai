import { isRecord } from '@devastion/pi-lib';

/** What `toAuth` hands to the provider as `apiKey`: the access token plus non-secret context. */
export type AuthKey = {
  readonly token: string;
  readonly projectId: string | undefined;
  readonly email: string | undefined;
  readonly expires: number | undefined;
};

export function encodeAuthKey(key: AuthKey): string {
  return JSON.stringify(key);
}

/** A string that is not our JSON is taken as a bare token, so a caller can pass one directly. */
export function decodeAuthKey(apiKey: string): AuthKey {
  try {
    const parsed: unknown = JSON.parse(apiKey);
    if (isRecord(parsed) && typeof parsed['token'] === 'string') {
      return {
        token: parsed['token'],
        projectId: typeof parsed['projectId'] === 'string' ? parsed['projectId'] : undefined,
        email: typeof parsed['email'] === 'string' ? parsed['email'] : undefined,
        expires: typeof parsed['expires'] === 'number' ? parsed['expires'] : undefined,
      };
    }
  } catch {
    // Not JSON: a bare token.
  }
  return { token: apiKey, projectId: undefined, email: undefined, expires: undefined };
}
