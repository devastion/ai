import { isRecord } from '@devastion/pi-lib';

export { GUARD_STATUS_EVENT } from '@devastion/pi-lib';

/** `undefined` for any payload that is not `{ enabled: boolean }`. */
export function isGuardEnabled(payload: unknown): boolean | undefined {
  if (!isRecord(payload)) {
    return undefined;
  }
  const { enabled } = payload;
  return typeof enabled === 'boolean' ? enabled : undefined;
}
