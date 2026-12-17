import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { ListCursor, listRows } from './list.ts';
import { inputRow, textInput } from './text-input.ts';
import { glyphs } from './tokens.ts';

export type ChoiceResult =
  | { kind: 'choice'; values: Array<number> }
  | { kind: 'text'; purpose: 'comment' | 'custom'; value: string }
  | { kind: 'cancel' };

export interface ChoiceDialogOptions {
  title: string;
  choices: ReadonlyArray<string>;
  multiple: boolean;

  freeform: boolean;
  theme: Theme;
  keys: KeybindingsManager;

  height: () => number;
  done: (result: ChoiceResult) => void;
  redraw: () => void;
}

const extras = ['Add comment', 'Write custom answer'];

const minimumChoices = 3;

export class ChoiceDialog implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly input;
  private readonly options: ChoiceDialogOptions;
  private readonly question: ReadonlyArray<string>;
  private readonly labels: ReadonlyArray<string>;
  private readonly cursor = new ListCursor();
  private listRows = 1;
  private readonly checked = new Set<number>();
  private mode: 'choices' | 'comment' | 'custom' = 'choices';

  constructor(options: ChoiceDialogOptions) {
    this.options = options;
    this.input = textInput(options.theme, 'Type your answer');

    this.question = options.title.split(/\r?\n/u).map(displayLabel);
    this.labels = [
      ...options.choices.map(displayLabel),
      ...(options.freeform ? extras : []),
    ];
  }
  get focused() {
    return this.mode !== 'choices' && this.input.focused;
  }
  set focused(value: boolean) {
    this.input.focused = value;
  }
  invalidate() {
    this.input.invalidate();
  }
  render(width: number) {
    const { theme, keys, multiple } = this.options;
    const inner = innerWidth(width);
    if (this.mode !== 'choices') {
      return frame(theme, width, [inputRow(this.input, inner)], {
        title: this.mode === 'comment' ? 'Add a comment' : 'Custom answer',
        footer: (room) =>
          hintText(
            keys,
            [
              { binding: 'tui.select.confirm', action: 'submit' },
              { binding: 'tui.select.cancel', action: 'back' },
            ],
            room,
            theme,
          ),
      });
    }
    const total = this.labels.length;
    const choices = this.options.choices.length;
    const room = Math.max(1, this.options.height() - frameRows);

    const badgeRoom = total > room ? `${total} / ${total}`.length + 3 : 0;
    const inline =
      this.question.length === 1 &&
      visibleWidth(this.question[0] ?? '') <= inner - 2 - badgeRoom;
    let text = inline
      ? []
      : this.question.flatMap((line) =>
          wrapTextWithAnsi(line, Math.max(1, inner)),
        );
    const textRoom = Math.max(0, room - Math.min(total, minimumChoices) - 1);
    if (text.length > textRoom) {
      text = textRoom
        ? [...text.slice(0, textRoom - 1), glyphs().ellipsis]
        : [];
    }
    const head = text.length ? [...text, ''] : [];
    this.listRows = Math.max(1, room - head.length);
    this.cursor.clamp(total, this.listRows);
    const { selected, offset } = this.cursor;
    const hints: Array<KeyHint> = [
      ...(multiple ? [{ key: 'space', action: 'toggle', priority: 1 }] : []),
      { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
      {
        binding: 'tui.select.confirm',
        action: multiple ? 'submit' : 'select',
        priority: 2,
      },
      { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
    ];
    return frame(
      theme,
      width,
      [
        ...head,
        ...listRows(theme, inner, {
          items: this.labels.map((label, index) => ({
            label,
            ...(index >= choices
              ? { quiet: true }
              : multiple
                ? { checked: this.checked.has(index) }
                : null),
          })),
          selected,
          offset,
          rows: this.listRows,
        }),
      ],
      {
        title: inline ? (this.question[0] ?? '') : 'Question',
        badge: total > this.listRows ? `${selected + 1} / ${total}` : '',
        footer: (space) => hintText(keys, hints, space, theme),
        scroll: {
          first: head.length,
          rows: this.listRows,
          offset,
          total,
        },
      },
    );
  }
  handleInput(data: string) {
    const { keys, done, redraw, multiple } = this.options;
    if (this.mode !== 'choices') {
      if (keys.matches(data, 'tui.select.cancel')) {
        this.mode = 'choices';
        this.input.focused = false;
        this.input.setValue('');
      } else if (keys.matches(data, 'tui.select.confirm')) {
        const value = this.input.getValue().trim();
        if (value) {
          done({ kind: 'text', purpose: this.mode, value });
          return;
        }
      } else {
        this.input.handleInput(data);
      }
      this.invalidate();
      redraw();
      return;
    }
    const choices = this.options.choices.length;
    const { selected } = this.cursor;
    if (keys.matches(data, 'tui.select.cancel')) {
      done({ kind: 'cancel' });
      return;
    }
    if (this.cursor.navigate(keys, data, this.labels.length, this.listRows)) {
      // Navigation consumed the key.
    } else if (multiple && data === ' ') {
      if (selected < choices && !this.checked.delete(selected)) {
        this.checked.add(selected);
      }
    } else if (keys.matches(data, 'tui.select.confirm')) {
      if (selected === choices) {
        this.mode = 'comment';
        this.input.focused = true;
      } else if (selected === choices + 1) {
        this.mode = 'custom';
        this.input.focused = true;
      } else if (multiple) {
        if (this.checked.size) {
          done({
            kind: 'choice',
            values: [...this.checked].toSorted((a, b) => a - b),
          });
          return;
        }
      } else {
        done({ kind: 'choice', values: [selected] });
        return;
      }
    } else {
      return;
    }
    this.invalidate();
    redraw();
  }
}
