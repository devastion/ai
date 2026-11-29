import { isRecord } from '../guards/index.ts';

/**
 * Event channels shared between extensions. A channel name is a wire contract: both sides import
 * it from here, and changing a string breaks every other extension that listens.
 */

/** The `ssh` extension publishes its status here. */
export const SSH_STATUS_EVENT = 'ssh/status/v1';
/** Publishing on this channel makes the `ssh` extension publish its current status again. */
export const SSH_STATUS_REQUEST_EVENT = 'ssh/status/request/v1';

/**
 * The `guard` extension is meant to publish `{ enabled: boolean }` here when it turns on or off.
 * It does not publish it yet; `vim-mode` listens already and treats silence as "enabled".
 */
export const GUARD_STATUS_EVENT = 'guard/status/v1';

export type SshStatus =
  | { readonly active: false }
  | { readonly active: true; readonly path: string };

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
