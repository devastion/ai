import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  matchesKey,
  replaceControlCharacters,
  stripTerminalSequences,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import type { Component, KeybindingsManager } from '@earendil-works/pi-tui';

import { diffRows, parseDiff, styleDiff } from './diff.ts';
import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { hintText, printableKey } from './key-hints.ts';
import { fit } from './layout.ts';
import { styles } from './style.ts';
import { glyphs } from './tokens.ts';

export type TextFormat = 'plain' | 'diff';

export interface TextViewerOptions {
  text: string;
  title?: string;

  format?: TextFormat;

  height: () => number;
  theme: Theme;
  keybindings: KeybindingsManager;
  requestRender: () => void;
  done: () => void;
}

export class TextViewer implements Component {
  readonly capturesViewportInput = true;
  private readonly options: TextViewerOptions;
  private readonly lines: ReadonlyArray<string>;
  private readonly hunks: ReturnType<typeof parseDiff>;
  private styled: ReturnType<typeof styleDiff> | undefined;
  private readonly title: string;
  private offset = 0;
  private pageRows = 1;
  private wrapWidth = -1;
  private rows: ReadonlyArray<string> = [];

  constructor(options: TextViewerOptions) {
    this.options = options;
    const diff = options.format === 'diff';
    this.hunks = diff ? parseDiff(options.text) : [];
    this.lines =
      options.text && !diff
        ? stripTerminalSequences(options.text)
            .split(/\r?\n/)
            .map((line) =>
              replaceControlCharacters(line.replaceAll('\t', '    ')),
            )
        : [];
    this.title = displayLabel(options.title ?? '');
  }

  private wrap(width: number): void {
    if (this.wrapWidth === width) {
      return;
    }
    const { theme, format } = this.options;
    if (format === 'diff') {
      this.styled ??= styleDiff(theme, this.hunks);
      this.rows = diffRows(theme, this.styled, width);
    } else {
      this.rows = this.lines.flatMap((line) =>
        wrapTextWithAnsi(line, Math.max(1, width)),
      );
    }
    this.wrapWidth = width;
  }

  invalidate(): void {
    this.wrapWidth = -1;
    this.styled = undefined;
  }

  render(width: number): ReadonlyArray<string> {
    const height = Math.floor(this.options.height());
    if (width <= 0 || !Number.isFinite(height) || height <= 0) {
      return [];
    }
    const { theme, keybindings } = this.options;

    const framed = height > frameRows;
    const inner = framed ? innerWidth(width) : width;
    this.wrap(inner);
    this.pageRows = framed ? height - frameRows : height;
    const total = this.rows.length;
    this.offset = Math.max(0, Math.min(this.offset, total - this.pageRows));
    const body = this.rows.slice(this.offset, this.offset + this.pageRows);
    if (!framed) {
      return body.map((row) => fit(row, width));
    }
    const end = Math.min(total, this.offset + this.pageRows);
    return frame(
      theme,
      width,
      total ? body : [styles(theme).meta('Nothing to show.')],
      {
        title: this.title,
        badge: total
          ? `${this.offset + 1}${glyphs().range}${end} / ${total}`
          : '',
        footer: (room) =>
          hintText(
            keybindings,
            [
              {
                binding: ['tui.select.up', 'tui.select.down'],
                action: 'scroll',
              },
              {
                binding: ['tui.select.pageUp', 'tui.select.pageDown'],
                action: 'page',
              },
              { key: 'g/G', action: 'top/end' },
              { binding: 'tui.select.cancel', action: 'close', priority: 2 },
            ],
            room,
            theme,
          ),
        scroll: { first: 0, rows: this.pageRows, offset: this.offset, total },
      },
    );
  }

  handleInput(data: string): void {
    const { keybindings, done, requestRender } = this.options;
    if (keybindings.matches(data, 'tui.select.cancel')) {
      done();
      return;
    }
    const key = printableKey(data);
    let delta: number;
    if (key === 'g' || matchesKey(data, 'home')) {
      delta = -this.rows.length;
    } else if (key === 'G' || matchesKey(data, 'end')) {
      delta = this.rows.length;
    } else if (keybindings.matches(data, 'tui.select.up')) {
      delta = -1;
    } else if (keybindings.matches(data, 'tui.select.down')) {
      delta = 1;
    } else if (keybindings.matches(data, 'tui.select.pageUp')) {
      delta = -this.pageRows;
    } else if (keybindings.matches(data, 'tui.select.pageDown')) {
      delta = this.pageRows;
    } else {
      return;
    }
    this.offset = Math.max(
      0,
      Math.min(this.offset + delta, this.rows.length - this.pageRows),
    );
    requestRender();
  }
}
