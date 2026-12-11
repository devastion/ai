import { getKeybindings, truncateToWidth } from '@earendil-works/pi-tui';
import type { Keybinding } from '@earendil-works/pi-tui';
import type { Theme, ThemeColor } from '@earendil-works/pi-coding-agent';

export type UiTheme = Pick<Theme, 'fg' | 'bg' | 'bold' | 'strikethrough'>;

export function statusText(
  theme: UiTheme,
  text: string,
  tone: ThemeColor = 'accent',
): string {
  return theme.fg(tone, text);
}

export function widgetLines(
  theme: UiTheme,
  items: ReadonlyArray<{ text: string; done: boolean }>,
): Array<string> {
  return items.map((item) =>
    item.done
      ? theme.fg('success', '☑ ') +
        theme.fg('muted', theme.strikethrough(item.text))
      : `${theme.fg('muted', '☐ ')}${item.text}`,
  );
}

export type KeyHint =
  | { binding: Keybinding; label: string }
  | { keys: string; label: string };

export function keyHints(
  theme: UiTheme,
  hints: ReadonlyArray<KeyHint>,
): string {
  const keybindings = getKeybindings();
  return hints
    .map((hint) => {
      const keys =
        'binding' in hint
          ? keybindings.getKeys(hint.binding).join('/')
          : hint.keys;
      return theme.fg('dim', keys) + theme.fg('muted', ` ${hint.label}`);
    })
    .join('  ');
}

export function truncate(text: string, width: number): string {
  return truncateToWidth(text, width, '…');
}
