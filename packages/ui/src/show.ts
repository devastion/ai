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
  overlay?: boolean;
}

type CustomOptions = NonNullable<Parameters<ExtensionUIContext['custom']>[1]>;

function customOptions(options: ShowOptions): CustomOptions | undefined {
  const { blocked, overlay } = options;
  if (blocked === undefined && overlay !== true) {
    return undefined;
  }
  const custom: CustomOptions =
    overlay === true
      ? {
          overlay: true,
          overlayOptions: { anchor: 'top-center', width: '80%' },
        }
      : {};
  if (blocked !== undefined) {
    custom.blocked = { kind: 'question', message: blocked };
  }
  return custom;
}

export async function show<T>(
  ui: ExtensionUIContext,
  options: ShowOptions,
  build: Build<T>,
): Promise<Shown<T> | undefined> {
  const { signal } = options;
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
    customOptions(options),
  );
  return shown;
}
