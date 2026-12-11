// Display helpers: the text extensions put in the status bar, widgets and key hints, styled only with theme tokens.
import { getKeybindings, truncateToWidth } from '@earendil-works/pi-tui';
import type { Keybinding } from '@earendil-works/pi-tui';
import type { Theme, ThemeColor } from '@earendil-works/pi-coding-agent';

/** The part of Pi's Theme the kit styles with; `ctx.ui.theme` and the theme `custom()` passes provide it. */
export type UiTheme = Pick<Theme, 'fg' | 'bg' | 'bold' | 'strikethrough'>;

/** A status-bar entry (`ctx.ui.setStatus`): `text` in one theme colour. */
export function statusText(
  theme: UiTheme,
  text: string,
  tone: ThemeColor = 'accent',
): string {
  return theme.fg(tone, text);
}

/** One widget line per item (`ctx.ui.setWidget`): a checkbox, and done items struck through. */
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

/** A key hint: a Pi keybinding, shown with the keys the user bound to it, or a fixed key text. */
export type KeyHint =
  | { binding: Keybinding; label: string }
  | { keys: string; label: string };

/** Key hints on one line, as Pi's own dialogs show them. */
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

/** `text` cut to `width` terminal columns with an ellipsis; ANSI styling and wide characters count correctly. */
export function truncate(text: string, width: number): string {
  return truncateToWidth(text, width, '…');
}
