import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { frame, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import { MultilineInput } from './multiline-input.ts';
import { overlay, overlaySizes } from './overlay.ts';
import { inputRow, textInput } from './text-input.ts';

export interface TextInputDialogOptions {
  title: string;

  initial?: string;
  theme: Theme;
  keys: KeybindingsManager;

  done: (value: string | undefined) => void;
  tui?: TUI;
  height?: () => number;
  multiline?: boolean;
  redraw?: () => void;
}

export class TextInputDialog implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: TextInputDialogOptions;
  private readonly input;
  constructor(options: TextInputDialogOptions) {
    this.options = options;
    this.input =
      options.multiline && options.tui && options.height && options.redraw
        ? new MultilineInput({
            tui: options.tui,
            theme: options.theme,
            keys: options.keys,
            initial: options.initial ?? '',
            title: displayLabel(options.title),
            height: options.height,
            multiline: true,
            done: options.done,
            redraw: options.redraw,
          })
        : textInput(options.theme, 'Type a response');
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
    if (this.input instanceof MultilineInput) {
      return this.input.render(width);
    }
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
    if (this.input instanceof MultilineInput) {
      this.input.handleInput(data);
      return;
    }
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
  options: { multiline?: boolean } = {},
): Promise<string | undefined> {
  return overlay<string | undefined>(
    ctx,
    {
      size: options.multiline
        ? { ...overlaySizes.prompt, height: 75 }
        : overlaySizes.prompt,
      fallback: undefined,
      signal,
      blocked: { kind: 'question', message: displayLabel(title) },
    },
    ({ theme, keys, tui, rows, redraw }, done) =>
      new TextInputDialog({
        title,
        initial,
        theme,
        keys,
        done,
        tui,
        height: rows,
        redraw,
        multiline: options.multiline,
      }),
  );
}
