import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import type { Component, OverlayHandle, TUI } from '@earendil-works/pi-tui';
import type { ExtensionUIContext } from '@earendil-works/pi-coding-agent';
import type { UiTheme } from './display.ts';

const MIN_COLUMNS = 100;
const HEIGHT_SHARE = 0.6;
const BORDER_ROWS = 2;

export interface SidePanelOptions {
  title: string;
  lines: ReadonlyArray<string>;
  onFitChange?: (fits: boolean) => void;
}

export interface SidePanel {
  setLines(lines: ReadonlyArray<string>): void;
  setHidden(hidden: boolean): void;
  scroll(rows: number): void;
  close(): void;
}

class SidePanelView implements Component {
  readonly #theme: UiTheme;
  readonly #tui: TUI;
  readonly #title: string;
  #lines: ReadonlyArray<string>;
  #offset = 0;

  constructor(
    theme: UiTheme,
    tui: TUI,
    title: string,
    lines: ReadonlyArray<string>,
  ) {
    this.#theme = theme;
    this.#tui = tui;
    this.#title = title;
    this.#lines = lines;
  }

  setLines(lines: ReadonlyArray<string>): void {
    this.#lines = lines;
  }

  scroll(rows: number): void {
    this.#offset = Math.max(0, this.#offset + rows);
  }

  render(width: number): Array<string> {
    const theme = this.#theme;
    const inner = Math.max(1, width - 2);
    const capacity = Math.max(
      1,
      Math.floor(this.#tui.terminal.rows * HEIGHT_SHARE) - BORDER_ROWS,
    );
    this.#offset = Math.min(
      this.#offset,
      Math.max(0, this.#lines.length - capacity),
    );
    const shown = this.#lines.slice(this.#offset, this.#offset + capacity);
    const range =
      this.#lines.length > capacity
        ? ` (${this.#offset + 1}-${this.#offset + shown.length}/${this.#lines.length})`
        : '';
    const header = truncateToWidth(` ${this.#title}${range} `, inner);
    const top = `╭${header}${'─'.repeat(Math.max(0, inner - visibleWidth(header)))}╮`;
    const side = theme.fg('borderMuted', '│');
    return [
      theme.fg('borderMuted', top),
      ...shown.map((line) => {
        const text = truncateToWidth(` ${line}`, inner);
        return `${side}${text}${' '.repeat(Math.max(0, inner - visibleWidth(text)))}${side}`;
      }),
      theme.fg('borderMuted', `╰${'─'.repeat(inner)}╯`),
    ];
  }

  invalidate(): void {}
}

export function openSidePanel(
  ui: ExtensionUIContext,
  options: SidePanelOptions,
): SidePanel {
  let view: SidePanelView | undefined;
  let tui: TUI | undefined;
  let handle: OverlayHandle | undefined;
  let finish: (() => void) | undefined;
  let lines = options.lines;
  let hidden = false;
  let fits: boolean | undefined;

  function fitsIn(columns: number): boolean {
    const now = columns >= MIN_COLUMNS;
    if (now !== fits) {
      fits = now;
      queueMicrotask(() => options.onFitChange?.(now));
    }
    return now;
  }

  void ui.custom<undefined>(
    (shownTui, theme, _keybindings, done) => {
      tui = shownTui;
      finish = () => {
        done(undefined);
      };
      view = new SidePanelView(theme, shownTui, options.title, lines);
      return view;
    },
    {
      overlay: true,
      overlayOptions: {
        anchor: 'right-center',
        width: '28%',
        minWidth: 28,
        maxHeight: '60%',
        margin: { right: 1, top: 1, bottom: 1 },
        visible: (columns) => fitsIn(columns),
        nonCapturing: true,
      },
      onHandle: (shown) => {
        handle = shown;
        shown.setHidden(hidden);
      },
    },
  );

  return {
    setLines(next) {
      lines = next;
      view?.setLines(next);
      tui?.requestRender();
    },
    setHidden(next) {
      hidden = next;
      handle?.setHidden(next);
      tui?.requestRender();
    },
    scroll(rows) {
      view?.scroll(rows);
      tui?.requestRender();
    },
    close() {
      handle?.hide();
      finish?.();
    },
  };
}
