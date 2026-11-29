import type { Part } from './store.ts';

/*
 * Nerd Font code points, written as escapes so the source stays readable.
 * OPEN: the spec lost its glyphs in transit, so these are best-known picks from Nerd Fonts 3.x,
 * not copies of the previous header. Check them in your terminal font.
 */
export const ICONS = {
  apple: '\u{F179}',
  linux: '\u{F17C}',
  nixos: '\u{F313}',
  generic: '\u{F108}',
  piBolt: '\u{F0E7}',
  editor: '\u{F040}',
} as const;

const EDITORS: Readonly<Record<string, Part>> = {
  nvim: { label: 'NeoVim', icon: '\u{E6AE}' },
  vim: { label: 'Vim', icon: '\u{E62B}' },
  vi: { label: 'Vim', icon: '\u{E62B}' },
  code: { label: 'VS Code', icon: '\u{E70C}' },
  'code-insiders': { label: 'VS Code', icon: '\u{E70C}' },
  hx: { label: 'Helix', icon: '\u{F1B2}' },
  zed: { label: 'Zed', icon: '\u{F135}' },
  emacs: { label: 'Emacs', icon: '\u{E632}' },
  emacsclient: { label: 'Emacs', icon: '\u{E632}' },
};

/** Known binary to label and icon; an unknown binary keeps its own name. */
export function editorPart(binary: string): Part {
  return (
    (Object.hasOwn(EDITORS, binary) ? EDITORS[binary] : undefined) ?? {
      label: binary,
      icon: ICONS.editor,
    }
  );
}
