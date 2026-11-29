/**
 * Terminal focus reporting (xterm mode 1004). Verified against pi-tui 1.7.0:
 * - `StdinBuffer` emits a complete CSI sequence, so `\e[I` and `\e[O` arrive whole.
 * - Regular mode never enables mode 1004; fullscreen mode (`TuiAltScreen`) does, and its viewport
 *   input listener, registered first, consumes both reports before an extension listener sees them.
 * So the extension enables the mode itself in regular mode only, and leaves focus unknown in
 * fullscreen mode.
 */
export const FOCUS_ENABLE = '\u001B[?1004h';
export const FOCUS_DISABLE = '\u001B[?1004l';
const FOCUS_IN = '\u001B[I';
const FOCUS_OUT = '\u001B[O';

/** `true` for a focus-in report, `false` for focus-out, `undefined` for any other input. */
export function parseFocus(data: string): boolean | undefined {
  if (data === FOCUS_IN) {
    return true;
  }
  return data === FOCUS_OUT ? false : undefined;
}

export type FocusLabel = 'focused' | 'unfocused' | 'unknown';

export function focusLabel(focused: boolean | undefined): FocusLabel {
  if (focused === undefined) {
    return 'unknown';
  }
  return focused ? 'focused' : 'unfocused';
}
