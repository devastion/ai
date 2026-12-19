import type { Theme } from '@earendil-works/pi-coding-agent';
import type { KeybindingsManager } from '@earendil-works/pi-tui';

import { frame } from './frame.ts';
import { hintRows, printableKey } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { styles } from './style.ts';

// Only for views without a text field, where "?" cannot be typed.
export function helpRequested(data: string): boolean {
  return printableKey(data) === '?';
}

// Lists every key, so the ones a narrow footer has to drop stay reachable behind "?".
export function keyHelp(
  theme: Theme,
  width: number,
  keys: KeybindingsManager,
  hints: ReadonlyArray<KeyHint>,
): Array<string> {
  return frame(theme, width, hintRows(keys, hints, theme), {
    title: 'Keys',
    footer: styles(theme).meta('any key closes'),
  });
}
