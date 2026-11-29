/** Channel the `ssh` extension publishes on (agent/extensions/ssh/src/status.ts). */
export const SSH_STATUS_EVENT = 'ssh/status/v1';
/** Asking on this channel makes the `ssh` extension publish its current status again. */
export const SSH_STATUS_REQUEST_EVENT = 'ssh/status/request/v1';

export type SshStatus =
  | { readonly active: false }
  | { readonly active: true; readonly path: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `undefined` for any payload that is not `{ active: object | null }`. */
export function parseSshStatus(payload: unknown): SshStatus | undefined {
  if (!isRecord(payload) || !('active' in payload)) {
    return undefined;
  }
  const { active } = payload;
  if (active === null) {
    return { active: false };
  }
  if (!isRecord(active)) {
    return undefined;
  }
  const { path } = active;
  return { active: true, path: typeof path === 'string' && path !== '' ? path : '/' };
}
