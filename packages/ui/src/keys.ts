// The kit's keys on top of Pi's rebindable `tui.select.*` bindings: j/k move, g/G jump to the ends, 1-9 pick.
import { decodePrintableKey, getSelectPageIndex } from '@earendil-works/pi-tui';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

/** The character a key types, also when the terminal reports it as a Kitty or modifyOtherKeys sequence. */
export function typed(data: string): string {
  return decodePrintableKey(data) ?? data;
}

/** The row a navigation key moves the cursor to, clamped to the list; undefined for any other key. */
export function navigate(
  keybindings: KeybindingsManager,
  data: string,
  cursor: number,
  count: number,
  pageSize: number,
): number | undefined {
  if (count === 0) {
    return undefined;
  }
  const key = typed(data);
  if (keybindings.matches(data, 'tui.select.up') || key === 'k') {
    return Math.max(0, cursor - 1);
  }
  if (keybindings.matches(data, 'tui.select.down') || key === 'j') {
    return Math.min(count - 1, cursor + 1);
  }
  if (key === 'g') {
    return 0;
  }
  if (key === 'G') {
    return count - 1;
  }
  return getSelectPageIndex(keybindings, data, cursor, count, pageSize);
}

/** The zero-based row a digit key 1-9 names; undefined for any other key. */
export function digit(data: string): number | undefined {
  const key = typed(data);
  return /^[1-9]$/.test(key) ? Number(key) - 1 : undefined;
}
