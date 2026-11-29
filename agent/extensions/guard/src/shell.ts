export { segments, UNPARSABLE } from '@devastion/pi-lib';

/** Case-insensitive pattern used by every shell rule and allow entry. */
export function compileShellPattern(source: string): RegExp {
  return new RegExp(source, 'iu');
}
