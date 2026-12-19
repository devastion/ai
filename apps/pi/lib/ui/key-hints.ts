import type { Theme } from '@earendil-works/pi-coding-agent';
import { decodePrintableKey } from '@earendil-works/pi-tui';
import type { Keybinding, KeybindingsManager } from '@earendil-works/pi-tui';

import { joinFitting } from './layout.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

export type KeyHint =
  | {
      binding: Keybinding | ReadonlyArray<Keybinding>;
      action: string;
      priority?: number;
    }
  | { key: string; action: string; priority?: number }
  | { text: string; priority?: number };

export function keyName(
  bindings: KeybindingsManager,
  binding: Keybinding,
): string | undefined {
  const key = bindings.getKeys(binding)[0];
  if (key === undefined) {
    return undefined;
  }
  const { arrow } = glyphs();
  const names: Readonly<Record<string, string>> = {
    escape: 'esc',
    up: arrow.up,
    down: arrow.down,
    left: arrow.left,
    right: arrow.right,
    pageUp: 'pgup',
    pageDown: 'pgdn',
    return: 'enter',
  };
  return names[key] ?? key;
}

function hintKeys(bindings: KeybindingsManager, hint: KeyHint) {
  if ('text' in hint) {
    return '';
  }
  if ('key' in hint) {
    return hint.key;
  }
  const list: ReadonlyArray<Keybinding> =
    typeof hint.binding === 'string' ? [hint.binding] : hint.binding;
  const keys = list
    .map((binding) => keyName(bindings, binding))
    .filter((key) => key !== undefined);

  return keys.length === list.length ? keys.join('/') : undefined;
}

// A hint whose binding has no key is left out, so the footer never names a key that does nothing.
function hintPart(
  bindings: KeybindingsManager,
  hint: KeyHint,
  theme: Theme,
): string | undefined {
  const s = styles(theme);
  if ('text' in hint) {
    return s.meta(hint.text);
  }
  const keys = hintKeys(bindings, hint);
  if (keys === undefined) {
    return undefined;
  }
  return `${s.accent(keys)} ${s.meta(hint.action)}`;
}

export function hintText(
  bindings: KeybindingsManager,
  hints: ReadonlyArray<KeyHint>,
  width: number,
  theme: Theme,
): string {
  const separator = ` ${glyphs().dot} `;
  return joinFitting(
    hints.flatMap((hint) => {
      const text = hintPart(bindings, hint, theme);
      return text === undefined ? [] : [{ text, priority: hint.priority ?? 0 }];
    }),
    width,
    styles(theme).chrome(separator),
  );
}

// Every hint on its own row, for the key sheet that shows what the footer had to drop.
export function hintRows(
  bindings: KeybindingsManager,
  hints: ReadonlyArray<KeyHint>,
  theme: Theme,
): Array<string> {
  return hints.flatMap((hint) => {
    const text = hintPart(bindings, hint, theme);
    return text === undefined ? [] : [text];
  });
}

export function printableKey(data: string): string | undefined {
  const plain = /^[^\p{Cc}\p{Cf}]$/u;
  if (plain.test(data)) {
    return data;
  }
  const char = decodePrintableKey(data);
  return char !== undefined && plain.test(char) ? char : undefined;
}
