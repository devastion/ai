import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import { wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { Component, KeybindingsManager } from '@earendil-works/pi-tui';

import { cleanText } from '../text.ts';
import { diffRows, parseDiff, styleDiff } from './diff.ts';
import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hintText, keyName } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { listRows } from './list.ts';
import { overlay, overlaySizes } from './overlay.ts';
import { styles } from './style.ts';

const narrowest = 24;

const fixedRows = 4;

export interface ConfirmDialogOptions {
  title: string;

  message: string;

  patch?: string | undefined;
  content?: string | undefined;
  theme: Theme;
  keys: KeybindingsManager;

  height: () => number;
  done: (allowed: boolean) => void;
  redraw: () => void;
}

export class ConfirmDialog implements Component {
  private readonly options: ConfirmDialogOptions;
  private readonly message: string;
  private readonly hunks: ReturnType<typeof parseDiff>;
  private lines: ReadonlyArray<string> = [];
  private linesWidth = -1;
  private selected = 0;
  private page = 0;
  private pages = 0;

  private seen = -1;

  private layout = '';
  constructor(options: ConfirmDialogOptions) {
    this.options = options;

    this.message = cleanText(
      [options.message, options.content].filter(Boolean).join('\n\n'),
    )
      .replaceAll(/[\p{Zl}\p{Zp}]/gu, '\n')
      .replaceAll('\t', '    ');
    this.hunks = parseDiff(options.patch ?? '');
  }
  invalidate() {
    this.linesWidth = -1;
  }
  private wrap(width: number) {
    if (this.linesWidth !== width) {
      const { theme } = this.options;
      this.lines = wrapTextWithAnsi(this.message, width);
      if (this.hunks.length) {
        this.lines = [
          ...this.lines,
          '',
          ...diffRows(theme, styleDiff(theme, this.hunks), width),
        ];
      }
      this.linesWidth = width;
    }
    return this.lines;
  }
  private restart(layout: string) {
    this.layout = layout;
    this.page = 0;
    this.selected = 0;
    this.seen = -1;
  }
  render(width: number) {
    const { theme, keys: keybindings, title, height } = this.options;
    const s = styles(theme);
    const inner = innerWidth(width);
    const capacity = height() - frameRows - fixedRows;
    if (capacity < 1 || width < narrowest) {
      this.pages = 0;
      this.restart('');
      return frame(
        theme,
        width,
        [`${keyName(keybindings, 'tui.select.cancel') ?? 'esc'} to deny`],
        { title: 'Resize to review', tone: 'warning' },
      );
    }
    const layout = `${inner}:${capacity}`;
    if (layout !== this.layout) {
      this.restart(layout);
    }
    const lines = this.wrap(inner);
    this.pages = Math.max(1, Math.ceil(lines.length / capacity));
    this.page = Math.min(this.page, this.pages - 1);
    this.seen = Math.max(this.seen, this.page);
    const last = this.page === this.pages - 1;
    if (!last) {
      this.selected = 0;
    }

    const answers = last
      ? [{ label: 'Deny' }, { label: 'Allow once' }]
      : [
          { label: 'Deny' },
          {
            label: `${keyName(keybindings, 'tui.select.pageDown') ?? 'pgdn'} to review the rest`,
            quiet: true,
          },
        ];
    const paging: ReadonlyArray<KeyHint> =
      this.pages > 1
        ? [
            {
              binding: ['tui.select.pageUp', 'tui.select.pageDown'],
              action: 'review',
              priority: 1,
            },
          ]
        : [];
    const hints: ReadonlyArray<KeyHint> = [
      ...paging,
      { binding: ['tui.select.up', 'tui.select.down'], action: 'select' },
      { binding: 'tui.select.confirm', action: 'confirm', priority: 3 },
      { binding: 'tui.select.cancel', action: 'deny', priority: 3 },
    ];
    return frame(
      theme,
      width,
      [
        s.title(displayLabel(title), 'warning'),
        ...lines.slice(this.page * capacity, (this.page + 1) * capacity),
        '',
        ...listRows(theme, inner, {
          items: answers,
          selected: this.selected,
          offset: 0,
          rows: answers.length,
        }),
      ],
      {
        title: 'Permission required',
        tone: 'warning',
        badge: this.pages > 1 ? `${this.page + 1} / ${this.pages}` : '',
        footer: (room) => hintText(keybindings, hints, room, theme),
      },
    );
  }
  handleInput(data: string) {
    const { keys, done, redraw } = this.options;
    if (keys.matches(data, 'tui.select.cancel')) {
      done(false);
      return;
    }
    const drawn = this.page <= this.seen;
    const last = this.pages > 0 && this.page === this.pages - 1 && drawn;
    if (keys.matches(data, 'tui.select.confirm')) {
      done(last && this.selected === 1);
      return;
    }
    if (keys.matches(data, 'tui.select.pageUp')) {
      this.page = Math.max(0, this.page - 1);
      this.selected = 0;
    } else if (
      keys.matches(data, 'tui.select.pageDown') &&
      this.page + 1 < this.pages &&
      drawn
    ) {
      this.page++;
    } else if (
      last &&
      (keys.matches(data, 'tui.select.up') ||
        keys.matches(data, 'tui.select.down'))
    ) {
      this.selected = this.selected === 0 ? 1 : 0;
    }
    redraw();
  }
}

export function confirmOverlay(
  ctx: ExtensionContext,
  title: string,
  message: string,
  options: {
    signal?: AbortSignal;
    timeout?: number;
    patch?: string;
    content?: string;
  } = {},
): Promise<boolean> {
  return overlay<boolean>(
    ctx,
    {
      size: overlaySizes.dialog,
      fallback: false,
      signal: options.signal,
      timeout: options.timeout,
      blocked: { kind: 'permission', message: displayLabel(title) },
    },
    ({ theme, keys, rows, redraw }, done) =>
      new ConfirmDialog({
        title,
        message,
        patch: options.patch,
        content: options.content,
        theme,
        keys,
        height: rows,
        done,
        redraw,
      }),
  );
}
