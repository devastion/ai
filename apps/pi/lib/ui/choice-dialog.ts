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
import { helpRequested, keyHelp } from './key-help.ts';
import { hintText, printableKey } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { MultilineInput } from './multiline-input.ts';
import { styles } from './style.ts';
import { WrappedList } from './wrapped-list.ts';

// Shared with the ask tool's schema, so the limit a user hits is the limit the tool accepts.
export const customAnswerLimit = 2000;

export type ChoiceResult =
  | { kind: 'choice'; values: Array<number>; comment?: string }
  | { kind: 'custom'; value: string }
  | { kind: 'cancel' };

export interface ChoiceDialogOptions {
  title: string;
  choices: ReadonlyArray<string>;
  multiple: boolean;

  freeform: boolean;
  initial?: number;
  extraHints?: ReadonlyArray<KeyHint>;
  theme: Theme;
  keys: KeybindingsManager;
  tui: TUI;

  height: () => number;
  done: (result: ChoiceResult) => void;
  redraw: () => void;
}

const mostOpen = 4;

export class ChoiceDialog implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: ChoiceDialogOptions;
  private readonly question: ReadonlyArray<string>;
  private readonly list = new WrappedList();
  private readonly checked = new Set<number>();
  private editor: MultilineInput | undefined;
  private comment = '';
  private help = false;

  constructor(options: ChoiceDialogOptions) {
    this.options = options;
    this.question = options.title.split(/\r?\n/u).map(displayLabel);
    if (options.initial !== undefined) {
      this.list.select(options.initial);
    }
  }

  get focused() {
    return this.editor?.focused ?? false;
  }
  set focused(value: boolean) {
    if (this.editor) {
      this.editor.focused = value;
    }
  }
  invalidate() {
    this.editor?.invalidate();
  }

  private labels(): ReadonlyArray<string> {
    const extras = this.options.freeform
      ? [this.comment ? 'Edit comment' : 'Add comment', 'Write custom answer']
      : [];
    return [...this.options.choices.map(displayLabel), ...extras];
  }

  private hints(): Array<KeyHint> {
    return [
      ...(this.options.multiple
        ? [{ key: 'space', action: 'toggle', priority: 1 } as const]
        : []),
      { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
      {
        binding: 'tui.select.confirm',
        action: this.options.multiple ? 'submit' : 'select',
        priority: 2,
      },
      { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
      ...(this.options.extraHints ?? []),
      { key: '?', action: 'keys', priority: -1 },
    ];
  }

  render(width: number) {
    const { theme, keys, multiple, height } = this.options;
    if (this.editor) {
      return this.editor.render(width);
    }
    if (this.help) {
      return keyHelp(theme, width, keys, this.hints());
    }
    const inner = innerWidth(width);
    const labels = this.labels();
    const total = labels.length;
    const choices = this.options.choices.length;
    const room = Math.max(1, height() - frameRows);

    const badgeRoom = total > room ? `${total} / ${total}`.length + 3 : 0;
    const inline =
      this.question.length === 1 &&
      visibleWidth(this.question[0] ?? '') <= inner - 2 - badgeRoom;
    const commentRows = this.comment
      ? wrapTextWithAnsi(
          `Comment: ${this.comment.replaceAll(/\s+/gu, ' ')}`,
          Math.max(1, inner),
        ).map((row) => styles(theme).meta(row))
      : [];
    const question = [
      ...(inline
        ? []
        : this.question.flatMap((line) =>
            wrapTextWithAnsi(line, Math.max(1, inner)),
          )),
      ...commentRows,
    ];
    const pinned = question.length <= Math.max(0, room - mostOpen);
    const intro = pinned ? [...question, ...(question.length ? [''] : [])] : [];
    const result = this.list.render(
      theme,
      inner,
      labels.map((label, index) => ({
        label,
        ...(index >= choices
          ? { quiet: true }
          : multiple
            ? { checked: this.checked.has(index) }
            : null),
      })),
      Math.max(1, room - intro.length),
      pinned ? [] : question,
    );
    const selected = this.list.selected;
    return frame(theme, width, [...intro, ...result.lines], {
      title: inline ? (this.question[0] ?? '') : 'Question',
      badge: total > result.scroll.rows ? `${selected + 1} / ${total}` : '',
      footer: (space) => hintText(keys, this.hints(), space, theme),
      scroll: {
        first: intro.length,
        ...result.scroll,
      },
    });
  }

  private openEditor(purpose: 'comment' | 'custom'): void {
    const { tui, theme, keys, height, redraw, done } = this.options;
    const editor = new MultilineInput({
      tui,
      theme,
      keys,
      initial: purpose === 'comment' ? this.comment : '',
      title: purpose === 'comment' ? 'Add a comment' : 'Custom answer',
      height,
      done: (value) => {
        this.editor = undefined;
        if (value === undefined) {
          return;
        }
        if (purpose === 'custom') {
          done({ kind: 'custom', value });
        } else {
          this.comment = value;
        }
      },
      redraw,
    });
    editor.setLimit(customAnswerLimit);
    this.editor = editor;
  }

  handleInput(data: string) {
    const { keys, done, redraw, multiple } = this.options;
    if (this.editor) {
      this.editor.handleInput(data);
      redraw();
      return;
    }
    if (this.help) {
      this.help = false;
      redraw();
      return;
    }
    const choices = this.options.choices.length;
    const labels = this.labels();
    const selected = this.list.selected;
    const result = (kind: ChoiceResult) => {
      done(
        this.comment && kind.kind === 'choice'
          ? { ...kind, comment: this.comment }
          : kind,
      );
    };
    if (keys.matches(data, 'tui.select.cancel')) {
      done({ kind: 'cancel' });
      return;
    }
    if (this.list.navigate(keys, data, labels.length)) {
      // Navigation consumed the key.
    } else if (multiple && printableKey(data) === ' ' && !this.list.visible) {
      this.list.revealSelected();
    } else if (multiple && printableKey(data) === ' ') {
      if (selected < choices && !this.checked.delete(selected)) {
        this.checked.add(selected);
      }
    } else if (keys.matches(data, 'tui.select.confirm') && !this.list.visible) {
      this.list.revealSelected();
    } else if (keys.matches(data, 'tui.select.confirm')) {
      if (selected >= choices) {
        this.openEditor(selected === choices ? 'comment' : 'custom');
      } else if (multiple && this.checked.size) {
        result({
          kind: 'choice',
          values: [...this.checked].toSorted((a, b) => a - b),
        });
        return;
      } else {
        // With nothing checked, Enter answers with the highlighted choice.
        result({ kind: 'choice', values: [selected] });
        return;
      }
    } else if (helpRequested(data)) {
      this.help = true;
    } else {
      return;
    }
    redraw();
  }
}
