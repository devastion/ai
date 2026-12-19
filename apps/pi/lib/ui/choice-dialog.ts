import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
  TUI,
} from '@earendil-works/pi-tui';

import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { MultilineInput } from './multiline-input.ts';
import { inputRow, textInput } from './text-input.ts';
import { WrappedList } from './wrapped-list.ts';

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
  tui?: TUI;
}

const extras = ['Add comment', 'Write custom answer'];

export class ChoiceDialog implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly input;
  private multilineInput: MultilineInput | undefined;
  private readonly options: ChoiceDialogOptions;
  private readonly question: ReadonlyArray<string>;
  private readonly labels: ReadonlyArray<string>;
  private readonly list = new WrappedList();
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
    return (
      this.mode !== 'choices' &&
      (this.multilineInput?.focused ?? this.input.focused)
    );
  }
  set focused(value: boolean) {
    this.input.focused = value;
    if (this.multilineInput) {
      this.multilineInput.focused = value;
    }
  }
  invalidate() {
    this.input.invalidate();
    this.multilineInput?.invalidate();
  }
  render(width: number) {
    const { theme, keys, multiple } = this.options;
    const inner = innerWidth(width);
    if (this.mode !== 'choices') {
      if (this.multilineInput) {
        return this.multilineInput.render(width);
      }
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
    const question = inline
      ? []
      : this.question.flatMap((line) =>
          wrapTextWithAnsi(line, Math.max(1, inner)),
        );
    const pinned = question.length <= Math.max(0, room - 4);
    const intro = pinned ? [...question, ...(question.length ? [''] : [])] : [];
    this.listRows = Math.max(1, room - intro.length);
    const result = this.list.render(
      theme,
      inner,
      this.labels.map((label, index) => ({
        label,
        ...(index >= choices
          ? { quiet: true }
          : multiple
            ? { checked: this.checked.has(index) }
            : null),
      })),
      this.listRows,
      pinned ? [] : question,
    );
    const selected = this.list.selected;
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
    return frame(theme, width, [...intro, ...result.lines], {
      title: inline ? (this.question[0] ?? '') : 'Question',
      badge: total > this.listRows ? `${selected + 1} / ${total}` : '',
      footer: (space) => hintText(keys, hints, space, theme),
      scroll: {
        first: intro.length,
        ...result.scroll,
      },
    });
  }
  handleInput(data: string) {
    const { keys, done, redraw, multiple } = this.options;
    if (this.mode !== 'choices') {
      if (this.multilineInput) {
        this.multilineInput.handleInput(data);
        this.invalidate();
        redraw();
        return;
      }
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
    const selected = this.list.selected;
    if (keys.matches(data, 'tui.select.cancel')) {
      done({ kind: 'cancel' });
      return;
    }
    if (this.list.navigate(keys, data, this.labels.length)) {
      // Navigation consumed the key.
    } else if (multiple && data === ' ' && !this.list.visible) {
      this.list.revealSelected();
    } else if (multiple && data === ' ') {
      if (selected < choices && !this.checked.delete(selected)) {
        this.checked.add(selected);
      }
    } else if (keys.matches(data, 'tui.select.confirm') && !this.list.visible) {
      this.list.revealSelected();
    } else if (keys.matches(data, 'tui.select.confirm')) {
      if (selected === choices || selected === choices + 1) {
        this.mode = selected === choices ? 'comment' : 'custom';
        if (this.options.tui) {
          const purpose = this.mode;
          this.multilineInput = new MultilineInput({
            tui: this.options.tui,
            theme: this.options.theme,
            keys,
            initial: '',
            title: purpose === 'comment' ? 'Add a comment' : 'Custom answer',
            height: this.options.height,
            multiline: true,
            redraw,
            done: (value) => {
              if (value === undefined) {
                this.mode = 'choices';
                this.multilineInput = undefined;
              } else {
                done({ kind: 'text', purpose, value });
              }
            },
          });
          this.multilineInput.setLimit(2000);
        } else {
          this.input.focused = true;
        }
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
