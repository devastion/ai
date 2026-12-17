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

export function hintText(
  bindings: KeybindingsManager,
  hints: ReadonlyArray<KeyHint>,
  width = Number.POSITIVE_INFINITY,
  theme?: Theme,
): string {
  const s = theme && styles(theme);
  const key = (text: string) => s?.accent(text) ?? text;
  const quiet = (text: string) => s?.meta(text) ?? text;
  const separator = ` ${glyphs().dot} `;
  return joinFitting(
    hints.flatMap((hint) => {
      const keys = hintKeys(bindings, hint);
      if (keys === undefined) {
        return [];
      }
      const text =
        'text' in hint
          ? quiet(hint.text)
          : `${key(keys)} ${quiet(hint.action)}`;
      return [{ text, priority: hint.priority ?? 0 }];
    }),
    width,
    s?.chrome(separator) ?? separator,
  );
}

export function printableKey(data: string): string | undefined {
  const plain = /^[^\p{Cc}\p{Cf}]$/u;
  if (plain.test(data)) {
    return data;
  }
  const char = decodePrintableKey(data);
  return char !== undefined && plain.test(char) ? char : undefined;
}
