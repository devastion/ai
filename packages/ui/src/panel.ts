// The frame every kit dialog shares: borders, a title, an optional body that scrolls when long, the dialog's content
// and its key hints. Every line is cut to the terminal width.
import {
  matchesKey,
  truncateToWidth,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import type { Component, Focusable } from '@earendil-works/pi-tui';
import type { UiTheme } from './display.ts';

/** Body lines shown at once; a longer body scrolls with shift+up and shift+down. */
const BODY_LINES = 12;

/** What a dialog shows inside the frame, and how it reacts to keys. */
export interface View {
  focused: boolean;
  handleInput(data: string): void;
  /** The content lines for `width` columns. */
  render(width: number): Array<string>;
  /** The key hints line. */
  hints(): string;
}

function wrap(text: string, width: number): Array<string> {
  return text.split('\n').flatMap((line) => wrapTextWithAnsi(line, width));
}

export class Panel {
  readonly #theme: UiTheme;
  readonly #title: string;
  readonly #body: string | undefined;
  #offset = 0;
  #bodyLines = 0;

  constructor(theme: UiTheme, title: string, body?: string) {
    this.#theme = theme;
    this.#title = title;
    this.#body = body;
  }

  /** Scrolls a long body for shift+up and shift+down; reports whether it used the key. */
  scroll(data: string): boolean {
    const step = matchesKey(data, 'shift+up')
      ? -1
      : matchesKey(data, 'shift+down')
        ? 1
        : 0;
    if (step === 0 || this.#bodyLines <= BODY_LINES) {
      return false;
    }
    this.#offset = Math.max(
      0,
      Math.min(this.#offset + step, this.#bodyLines - BODY_LINES),
    );
    return true;
  }

  render(
    width: number,
    content: ReadonlyArray<string>,
    hints: string,
  ): Array<string> {
    const theme = this.#theme;
    const inner = Math.max(1, width - 2);
    const border = theme.fg('border', '─'.repeat(Math.max(1, width)));
    const lines = [
      border,
      ...wrap(this.#title, inner).map(
        (line) => ` ${theme.fg('accent', theme.bold(line))}`,
      ),
    ];
    if (this.#body !== undefined && this.#body !== '') {
      const body = wrap(this.#body, inner);
      this.#bodyLines = body.length;
      this.#offset = Math.min(
        this.#offset,
        Math.max(0, body.length - BODY_LINES),
      );
      lines.push(
        '',
        ...body
          .slice(this.#offset, this.#offset + BODY_LINES)
          .map((line) => ` ${theme.fg('muted', line)}`),
      );
      if (body.length > BODY_LINES) {
        const last = Math.min(this.#offset + BODY_LINES, body.length);
        lines.push(
          ` ${theme.fg('dim', `lines ${this.#offset + 1}-${last} of ${body.length} · shift+↑↓ scroll`)}`,
        );
      }
    }
    lines.push(
      '',
      ...content.map((line) => ` ${line}`),
      '',
      ` ${hints}`,
      border,
    );
    return lines.map((line) => truncateToWidth(line, width));
  }
}

/** A View in a Panel, as the component `ctx.ui.custom()` shows; it re-renders after every key. */
export class DialogComponent implements Component, Focusable {
  readonly #panel: Panel;
  readonly #view: View;
  readonly #requestRender: () => void;

  constructor(panel: Panel, view: View, requestRender: () => void) {
    this.#panel = panel;
    this.#view = view;
    this.#requestRender = requestRender;
  }

  get focused(): boolean {
    return this.#view.focused;
  }

  set focused(value: boolean) {
    this.#view.focused = value;
  }

  handleInput(data: string): void {
    if (!this.#panel.scroll(data)) {
      this.#view.handleInput(data);
    }
    this.#requestRender();
  }

  render(width: number): Array<string> {
    return this.#panel.render(
      width,
      this.#view.render(Math.max(1, width - 2)),
      this.#view.hints(),
    );
  }

  invalidate(): void {
    // Nothing is cached: every render reads the current state.
  }
}
