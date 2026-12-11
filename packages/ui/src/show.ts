import type {
  ExtensionUIContext,
  Theme,
} from '@earendil-works/pi-coding-agent';
import type {
  Component,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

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
  blocked?: string;
}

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
