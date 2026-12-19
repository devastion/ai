import type { Theme } from '@earendil-works/pi-coding-agent';
import { Editor } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { frame, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function graphemeLength(text: string): number {
  return [...graphemes.segment(text)].length;
}

interface MultilineInputOptions {
  tui: TUI;
  theme: Theme;
  keys: KeybindingsManager;
  initial: string;
  title: string;
  height: () => number;
  multiline: boolean;
  done: (value: string | undefined) => void;
  redraw: () => void;
}

export class MultilineInput implements Component, Focusable {
  readonly capturesViewportInput = true;
  readonly editor: Editor;
  private readonly options: MultilineInputOptions;
  private maxChars: number | undefined;

  constructor(options: MultilineInputOptions) {
    this.options = options;
    const s = styles(options.theme);
    const g = glyphs();
    this.editor = new Editor(options.tui, {
      borderColor: (text) =>
        s.chrome(
          text
            .replaceAll('─', g.rule)
            .replaceAll('↑', g.arrow.up)
            .replaceAll('↓', g.arrow.down),
        ),
      selectList: {
        selectedPrefix: (text) => s.accent(text),
        selectedText: (text) => s.accent(text),
        description: (text) => s.meta(text),
        scrollInfo: (text) => s.meta(text),
        noMatch: (text) => s.meta(text),
      },
    });
    this.editor.setPaddingX(1);
    this.editor.focused = true;
    this.editor.disableSubmit = !options.multiline;
    this.editor.setText(options.initial);
    this.editor.onSubmit = (text) => {
      if (
        text.trim() &&
        (this.maxChars === undefined || graphemeLength(text) <= this.maxChars)
      ) {
        options.done(text);
      }
    };
  }

  get focused() {
    return this.editor.focused;
  }
  set focused(value: boolean) {
    this.editor.focused = value;
  }
  setLimit(maxChars: number | undefined) {
    this.maxChars = maxChars;
  }
  getValue() {
    return this.editor.getExpandedText();
  }
  setValue(value: string) {
    this.editor.setText(value);
  }
  invalidate() {
    this.editor.invalidate();
  }

  render(width: number) {
    const { theme, keys, title, height } = this.options;
    const bodyRows = Math.max(1, height() - 2);
    const widthAvailable = innerWidth(width);
    if (bodyRows < 5 || widthAvailable < 8) {
      return frame(theme, width, ['Resize terminal to edit this prompt.'], {
        title,
        footer: (room) =>
          hintText(
            keys,
            [{ binding: 'tui.select.cancel', action: 'cancel' }],
            room,
            theme,
          ),
      });
    }
    const editorRows = this.editor.render(widthAvailable);
    const visibleRows =
      editorRows.length > bodyRows
        ? editorRows.slice(1, -1).slice(0, bodyRows)
        : editorRows;
    const used = graphemeLength(this.getValue());
    const count =
      this.maxChars === undefined
        ? ''
        : styles(theme).tone(
            used > this.maxChars
              ? 'error'
              : used >= this.maxChars * 0.9
                ? 'warning'
                : 'muted',
            `${used}/${this.maxChars}`,
          );
    return frame(theme, width, visibleRows, {
      title,
      badge: count,
      footer: (room) =>
        hintText(
          keys,
          [
            ...(this.options.multiline
              ? [{ binding: 'tui.input.newLine', action: 'newline' } as const]
              : []),
            { binding: 'tui.input.submit', action: 'submit', priority: 2 },
            { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
          ],
          room,
          theme,
        ),
    });
  }

  handleInput(data: string) {
    const { keys, done, redraw, multiline } = this.options;
    if (keys.matches(data, 'tui.select.cancel')) {
      done(undefined);
      return;
    }
    const newline = data === '\n' || keys.matches(data, 'tui.input.newLine');
    if (
      !newline &&
      keys.matches(data, 'tui.input.submit') &&
      this.maxChars !== undefined &&
      graphemeLength(this.getValue()) > this.maxChars
    ) {
      redraw();
      return;
    }
    if (!multiline && keys.matches(data, 'tui.input.submit')) {
      const value = this.getValue();
      if (value.trim()) {
        done(value);
      }
      return;
    }
    this.editor.handleInput(data);
    redraw();
  }
}
