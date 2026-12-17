import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  Focusable,
  KeybindingsManager,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { frame, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import { overlay, overlaySizes } from './overlay.ts';
import { inputRow, textInput } from './text-input.ts';

export interface TextInputDialogOptions {
  title: string;

  initial?: string;
  theme: Theme;
  keys: KeybindingsManager;

  done: (value: string | undefined) => void;
}

export class TextInputDialog implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: TextInputDialogOptions;
  private readonly input;
  constructor(options: TextInputDialogOptions) {
    this.options = options;
    this.input = textInput(options.theme, 'Type a response');
    this.input.setValue(options.initial ?? '');
  }
  get focused() {
    return this.input.focused;
  }
  set focused(value: boolean) {
    this.input.focused = value;
  }
  invalidate() {
    this.input.invalidate();
  }
  render(width: number) {
    const { theme, keys, title } = this.options;
    return frame(theme, width, [inputRow(this.input, innerWidth(width))], {
      title: displayLabel(title),
      footer: (room) =>
        hintText(
          keys,
          [
            { binding: 'tui.select.confirm', action: 'submit' },
            { binding: 'tui.select.cancel', action: 'cancel' },
          ],
          room,
          theme,
        ),
    });
  }
  handleInput(data: string) {
    const { keys, done } = this.options;
    if (keys.matches(data, 'tui.select.cancel')) {
      done(undefined);
    } else if (keys.matches(data, 'tui.select.confirm')) {
      done(this.input.getValue());
    } else {
      this.input.handleInput(data);
    }
  }
}

export function inputDialog(
  ctx: ExtensionContext,
  title: string,
  initial = '',
  signal?: AbortSignal,
): Promise<string | undefined> {
  return overlay<string | undefined>(
    ctx,
    {
      size: overlaySizes.prompt,
      fallback: undefined,
      signal,
      blocked: { kind: 'question', message: displayLabel(title) },
    },
    ({ theme, keys }, done) =>
      new TextInputDialog({ title, initial, theme, keys, done }),
  );
}
