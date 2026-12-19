import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import { wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type { Component, KeybindingsManager } from '@earendil-works/pi-tui';

import { cleanText } from '../text.ts';
import { diffRows, parseDiff, styleDiff } from './diff.ts';
import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hintText, keyName } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { overlay, overlaySizes } from './overlay.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

const minimumWidth = 24;

export interface ConfirmAnswer {
  value: string;
  label: string;
}

const defaultAnswers: ReadonlyArray<ConfirmAnswer> = [
  { value: 'deny', label: 'Deny' },
  { value: 'once', label: 'Allow once' },
];

export interface ConfirmDialogOptions {
  title: string;

  message: string;

  patch?: string | undefined;
  content?: string | undefined;

  answers?: ReadonlyArray<ConfirmAnswer> | undefined;
  theme: Theme;
  keys: KeybindingsManager;

  height: () => number;
  done: (value: string) => void;
  redraw: () => void;
}

export class ConfirmDialog implements Component {
  private readonly options: ConfirmDialogOptions;
  private readonly message: string;
  private readonly hunks: ReturnType<typeof parseDiff>;
  private readonly answers: ReadonlyArray<ConfirmAnswer>;
  private lines: ReadonlyArray<string> = [];
  private linesWidth = -1;
  private selected = 0;
  private page = 0;
  private pages = 0;

  private seen = -1;
  private answersFit = false;

  private layout = '';
  constructor(options: ConfirmDialogOptions) {
    this.options = options;

    this.message = cleanText(
      [options.message, options.content].filter(Boolean).join('\n\n'),
    )
      .replaceAll(/[\p{Zl}\p{Zp}]/gu, '\n')
      .replaceAll('\t', '    ');
    this.hunks = parseDiff(options.patch ?? '');
    this.answers = (options.answers ?? defaultAnswers).map(
      ({ value, label }) => ({ value, label: displayLabel(label) }),
    );
  }
  // The first answer is the safe one; every way out without a choice lands on it.
  private get safe(): ConfirmAnswer {
    return this.answers[0] ?? { value: 'deny', label: 'Deny' };
  }
  private reviewLabel(): string {
    return `${keyName(this.options.keys, 'tui.select.pageDown') ?? 'pgdn'} to review the rest`;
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
    const marker = glyphs().marker;
    const inner = innerWidth(width);
    const rowsOf = (labels: ReadonlyArray<string>) =>
      labels.reduce(
        (total, label) =>
          total + wrapTextWithAnsi(label, Math.max(1, inner - 2)).length,
        0,
      );
    const answerRowCount = rowsOf(this.answers.map(({ label }) => label));
    // A page that is not the last shows a different pair of rows, which must fit too.
    const pagedRowCount = rowsOf([this.safe.label, this.reviewLabel()]);
    const capacity =
      height() - frameRows - 2 - Math.max(answerRowCount, pagedRowCount);
    if (capacity < 1 || width < minimumWidth) {
      this.pages = 0;
      this.restart('');
      return frame(
        theme,
        width,
        [
          `${keyName(keybindings, 'tui.select.cancel') ?? 'esc'} to ${this.safe.label.toLowerCase()}`,
        ],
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

    const visibleLabels = last
      ? this.answers.map(({ label }) => label)
      : [this.safe.label, this.reviewLabel()];
    const visibleRows = visibleLabels.map((label) =>
      wrapTextWithAnsi(label, Math.max(1, inner - 2)),
    );
    const answerRows = visibleRows.flat();
    const answerStarts: Array<number> = [];
    let answerCount = 0;
    for (const rows of visibleRows) {
      answerStarts.push(answerCount);
      answerCount += rows.length;
    }
    const answerLines = answerRows.map((label, row) => {
      const selected = answerStarts[this.selected] === row;
      const continuation = answerStarts.some(
        (start, index) =>
          start < row && row < (answerStarts[index + 1] ?? answerRows.length),
      );
      const prefix = selected && !continuation ? `${marker} ` : '  ';
      return (selected ? s.accent : (text: string) => text)(
        `${prefix}${label}`,
      );
    });
    this.answersFit = last;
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
    // Before the last page, Enter and Esc both give the safe answer, so one hint is enough.
    const hints: ReadonlyArray<KeyHint> = last
      ? [
          ...paging,
          { binding: ['tui.select.up', 'tui.select.down'], action: 'select' },
          { binding: 'tui.select.confirm', action: 'confirm', priority: 3 },
          {
            binding: 'tui.select.cancel',
            action: this.safe.label.toLowerCase(),
            priority: 3,
          },
        ]
      : [
          ...paging,
          {
            binding: 'tui.select.cancel',
            action: this.safe.label.toLowerCase(),
            priority: 3,
          },
        ];
    return frame(
      theme,
      width,
      [
        s.title(displayLabel(title), 'warning'),
        ...lines.slice(this.page * capacity, (this.page + 1) * capacity),
        '',
        ...answerLines,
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
      done(this.safe.value);
      return;
    }
    const drawn = this.page <= this.seen;
    const last = this.pages > 0 && this.page === this.pages - 1 && drawn;
    if (keys.matches(data, 'tui.select.confirm')) {
      done(
        last && this.answersFit
          ? (this.answers[this.selected] ?? this.safe).value
          : this.safe.value,
      );
      return;
    }
    const count = this.answers.length;
    if (keys.matches(data, 'tui.select.pageUp')) {
      this.page = Math.max(0, this.page - 1);
      this.selected = 0;
    } else if (
      keys.matches(data, 'tui.select.pageDown') &&
      this.page + 1 < this.pages &&
      drawn
    ) {
      this.page++;
    } else if (last && keys.matches(data, 'tui.select.up')) {
      this.selected = (this.selected + count - 1) % count;
    } else if (last && keys.matches(data, 'tui.select.down')) {
      this.selected = (this.selected + 1) % count;
    }
    redraw();
  }
}

interface ConfirmOptions {
  signal?: AbortSignal;
  timeout?: number;
  patch?: string;
  content?: string;
}

export function confirmOverlay(
  ctx: ExtensionContext,
  title: string,
  message: string,
  options?: ConfirmOptions & { answers?: undefined },
): Promise<boolean>;
export function confirmOverlay(
  ctx: ExtensionContext,
  title: string,
  message: string,
  options: ConfirmOptions & { answers: ReadonlyArray<ConfirmAnswer> },
): Promise<string>;
export function confirmOverlay(
  ctx: ExtensionContext,
  title: string,
  message: string,
  options: ConfirmOptions & {
    answers?: ReadonlyArray<ConfirmAnswer> | undefined;
  } = {},
): Promise<boolean | string> {
  const { answers } = options;
  if (
    answers &&
    (answers.length < 2 ||
      answers.length > 4 ||
      new Set(answers.map(({ value }) => value)).size !== answers.length ||
      answers.some(({ label }) => !displayLabel(label)))
  ) {
    return Promise.reject(
      new Error(
        'confirmOverlay needs 2 to 4 answers with unique values and nonblank labels.',
      ),
    );
  }
  return overlay<string>(
    ctx,
    {
      size: overlaySizes.dialog,
      fallback: answers?.[0]?.value ?? 'deny',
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
        answers,
        theme,
        keys,
        height: rows,
        done,
        redraw,
      }),
  ).then((value) => (answers ? value : value === 'once'));
}
