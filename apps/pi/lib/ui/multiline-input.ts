import type { Theme } from '@earendil-works/pi-coding-agent';
import { Editor, stripTerminalSequences } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { frame, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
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
  done: (value: string | undefined) => void;
  redraw: () => void;
}

// The editor draws its scroll position in its own borders. Those borders are dropped and the position is shown in the frame, so the layout stays the same whatever the length.
const moreNote = /([↑↓]) (\d+) more/u;

export class MultilineInput implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly editor: Editor;
  private readonly options: MultilineInputOptions;
  private maxChars: number | undefined;

  constructor(options: MultilineInputOptions) {
    this.options = options;
    const s = styles(options.theme);
    this.editor = new Editor(options.tui, {
      // The borders are stripped in render, so this colour is never drawn.
      borderColor: s.chrome,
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
    const g = glyphs();
    const s = styles(theme);
    const editorRows = this.editor.render(widthAvailable);
    const visibleRows = editorRows.slice(1, -1).slice(0, bodyRows);
    const scroll = [editorRows[0], editorRows.at(-1)]
      .map((row) => moreNote.exec(stripTerminalSequences(row ?? '')))
      .flatMap((found) =>
        found
          ? [`${found[1] === '↑' ? g.arrow.up : g.arrow.down} ${found[2]} more`]
          : [],
      );
    const used = graphemeLength(this.getValue());
    const limit = this.maxChars;
    const overBy = limit === undefined ? 0 : used - limit;
    const count =
      limit === undefined
        ? ''
        : s.tone(
            overBy > 0 ? 'error' : used >= limit * 0.9 ? 'warning' : 'muted',
            `${used}/${limit}`,
          );
    const badge = [...scroll.map((note) => s.meta(note)), count]
      .filter(Boolean)
      .join(s.chrome(` ${g.dot} `));
    const cancel: KeyHint = {
      binding: 'tui.select.cancel',
      action: 'cancel',
      priority: 2,
    };
    return frame(theme, width, visibleRows, {
      title,
      badge,
      footer: (room) =>
        hintText(
          keys,
          overBy > 0
            ? [
                { text: `${overBy} characters over the limit`, priority: 3 },
                cancel,
              ]
            : [
                { binding: 'tui.input.newLine', action: 'newline' },
                { binding: 'tui.input.submit', action: 'submit', priority: 2 },
                cancel,
              ],
          room,
          theme,
        ),
    });
  }

  handleInput(data: string) {
    const { keys, done, redraw } = this.options;
    if (keys.matches(data, 'tui.select.cancel')) {
      done(undefined);
      return;
    }
    // Over the limit, Enter must not reach the editor, which would clear the text.
    if (
      !keys.matches(data, 'tui.input.newLine') &&
      data !== '\n' &&
      keys.matches(data, 'tui.input.submit') &&
      this.maxChars !== undefined &&
      graphemeLength(this.getValue()) > this.maxChars
    ) {
      redraw();
      return;
    }
    this.editor.handleInput(data);
    redraw();
  }
}
