// Shows a kit component through `ctx.ui.custom()`, and tells the caller when custom UI is unavailable so it can fall
// back to Pi's built-in dialogs.
import type {
  ExtensionUIContext,
  Theme,
} from '@earendil-works/pi-coding-agent';
import type {
  Component,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

/** The component's result, boxed so that a cancel (undefined) differs from no custom UI at all. */
export interface Shown<T> {
  result: T | undefined;
}

export type Build<T> = (
  tui: TUI,
  theme: Theme,
  keybindings: KeybindingsManager,
  finish: (result: T | undefined) => void,
) => Component;

export interface ShowOptions {
  signal?: AbortSignal | undefined;
  /** Reported as blocked on a question (OSC 7501) while the component waits; leave out for views. */
  blocked?: string;
}

/** The component's result, or undefined when this mode has no custom UI (RPC answers `custom()` with undefined). */
export async function show<T>(
  ui: ExtensionUIContext,
  options: ShowOptions,
  build: Build<T>,
): Promise<Shown<T> | undefined> {
  const { signal, blocked } = options;
  if (signal?.aborted === true) {
    return { result: undefined };
  }
  const shown: Shown<T> | undefined = await ui.custom<Shown<T>>(
    (tui, theme, keybindings, done) => {
      let settled = false;
      const finish = (result: T | undefined) => {
        if (settled) {
          return;
        }
        settled = true;
        signal?.removeEventListener('abort', abort);
        done({ result });
      };
      const abort = () => {
        finish(undefined);
      };
      signal?.addEventListener('abort', abort, { once: true });
      return build(tui, theme, keybindings, finish);
    },
    blocked === undefined
      ? undefined
      : { blocked: { kind: 'question', message: blocked } },
  );
  return shown;
}
