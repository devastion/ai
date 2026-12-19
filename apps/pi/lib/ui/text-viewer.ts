import { highlightCode } from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  Markdown,
  matchesKey,
  replaceControlCharacters,
  stripTerminalSequences,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import type {
  Component,
  KeybindingsManager,
  MarkdownTheme,
} from '@earendil-works/pi-tui';

import { diffLayout, parseDiff, styleDiff } from './diff.ts';
import { displayLabel } from './display-label.ts';
import { frame, frameRows, innerWidth } from './frame.ts';
import { helpRequested, keyHelp } from './key-help.ts';
import { hintText, printableKey } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { fit } from './layout.ts';
import { findMatches, markRow } from './search.ts';
import type { Mark, Match } from './search.ts';
import { styles } from './style.ts';
import { inputRow, textInput } from './text-input.ts';
import { glyphs } from './tokens.ts';

export type TextFormat = 'plain' | 'diff' | 'markdown';

// Built from the overlay's theme; getMarkdownTheme() reads a global that another module copy may not have set.
function markdownTheme(theme: Theme): MarkdownTheme {
  const s = styles(theme);
  return {
    heading: (text) => s.title(text),
    link: s.accent,
    linkUrl: s.meta,
    code: s.accent,
    codeBlock: (text) => text,
    codeBlockBorder: s.chrome,
    quote: s.meta,
    quoteBorder: s.chrome,
    hr: s.chrome,
    listBullet: s.accent,
    bold: (text) => theme.bold(text),
    italic: (text) => theme.italic(text),
    strikethrough: (text) => theme.strikethrough(text),
    underline: (text) => theme.underline(text),
    highlightCode: (code, lang) => highlightCode(code, lang),
  };
}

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

interface Place {
  line: number;
  from: number;
  to: number;
  hunk: boolean;
}

export class TextViewer implements Component {
  readonly capturesViewportInput = true;
  private readonly options: TextViewerOptions;
  private readonly lines: ReadonlyArray<string>;
  private readonly hunks: ReturnType<typeof parseDiff>;
  private readonly input;
  private readonly markdown: Markdown | undefined;
  private sources: ReadonlyArray<string>;
  private styled: ReturnType<typeof styleDiff> | undefined;
  private readonly title: string;
  private offset = 0;
  private pageRows = 1;
  private wrapWidth = -1;
  private rows: ReadonlyArray<string> = [];
  private places: ReadonlyArray<Place> = [];
  private query = '';
  // While typing, the query is applied as each key arrives; Esc puts back the one that was in effect.
  private typing = false;
  private before = '';
  private help = false;
  private matches: ReadonlyArray<Match> = [];
  private current = -1;
  private jump = false;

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
    this.sources = diff
      ? this.hunks.flatMap(({ lines }) => lines.map(({ text }) => text))
      : this.lines;
    this.title = displayLabel(options.title ?? '');
    this.input = textInput(options.theme, 'Search');
    this.markdown =
      options.format === 'markdown'
        ? new Markdown(
            this.lines.join('\n'),
            0,
            0,
            markdownTheme(options.theme),
          )
        : undefined;
  }

  private rendered(width: number): ReadonlyArray<string> {
    try {
      return this.markdown?.render(Math.max(1, width)) ?? [];
    } catch {
      return this.lines.flatMap((line) =>
        wrapTextWithAnsi(line, Math.max(1, width)),
      );
    }
  }

  private marks(): Map<number, Array<Mark>> {
    const marks = new Map<number, Array<Mark>>();
    for (const [index, { line, start, end }] of this.matches.entries()) {
      const list = marks.get(line) ?? [];
      list.push({ start, end, current: index === this.current });
      marks.set(line, list);
    }
    return marks;
  }

  private wrap(width: number): void {
    if (this.wrapWidth === width) {
      return;
    }
    const { theme, format } = this.options;
    const rendered = this.markdown ? this.rendered(width) : undefined;
    if (rendered) {
      this.sources = rendered.map((row) => stripTerminalSequences(row));
    }
    this.matches = findMatches(this.sources, this.query);
    this.current = Math.min(this.current, this.matches.length - 1);
    const marks = this.marks();
    if (rendered) {
      this.rows = rendered.map((row, line) =>
        markRow(theme, row, this.sources[line] ?? '', 0, marks.get(line)),
      );
      this.places = this.sources.map((source, line) => ({
        line,
        from: 0,
        to: source.length,
        hunk: false,
      }));
    } else if (format === 'diff') {
      this.styled ??= styleDiff(theme, this.hunks);
      const layout = diffLayout(theme, this.styled, width, marks);
      this.rows = layout.map(({ row }) => row);
      this.places = layout;
    } else {
      const rows: Array<string> = [];
      const places: Array<Place> = [];
      for (const [line, text] of this.lines.entries()) {
        let cursor = 0;
        for (const row of wrapTextWithAnsi(text, Math.max(1, width))) {
          const found = text.indexOf(row, cursor);
          const from = found < 0 ? cursor : found;
          cursor = from + row.length;
          rows.push(markRow(theme, row, row, from, marks.get(line)));
          places.push({ line, from, to: cursor, hunk: false });
        }
      }
      this.rows = rows;
      this.places = places;
    }
    this.wrapWidth = width;
  }

  private rowOf({ line, start }: Match): number {
    return Math.max(
      0,
      this.places.findLastIndex(
        (place) => place.line === line && place.from <= start,
      ),
    );
  }

  private seek(): void {
    const match = this.matches[this.current];
    if (match) {
      this.offset = this.rowOf(match);
    }
  }

  private hunkRows(): Array<number> {
    return this.places.flatMap(({ hunk, from }, row) =>
      hunk && from === 0 ? [row] : [],
    );
  }

  private search(query: string): void {
    this.query = query;
    this.current = -1;
    this.matches = [];
    this.jump = query !== '';
    this.wrapWidth = -1;
  }

  private status(): string {
    if (!this.matches.length) {
      return this.input.getValue() ? 'no matches' : '';
    }
    return `${this.current + 1} of ${this.matches.length}`;
  }

  private hints(): Array<KeyHint> {
    const found: Array<KeyHint> = this.query
      ? [
          {
            text: `/${displayLabel(this.query)}  ${this.status() || 'no matches'}`,
            priority: 3,
          },
        ]
      : [];
    return [
      ...found,
      { binding: ['tui.select.up', 'tui.select.down'], action: 'scroll' },
      {
        binding: ['tui.select.pageUp', 'tui.select.pageDown'],
        action: 'page',
      },
      { key: 'g/G', action: 'top/end' },
      { key: '/', action: 'search', priority: 1 },
      ...(this.query ? [{ key: 'n/N', action: 'match', priority: 1 }] : []),
      ...(this.hunkRows().length
        ? [{ key: '[/]', action: 'hunk', priority: 1 }]
        : []),
      {
        binding: 'tui.select.cancel',
        action: this.query ? 'clear' : 'close',
        priority: 2,
      },
      { key: '?', action: 'keys', priority: -1 },
    ];
  }

  invalidate(): void {
    this.wrapWidth = -1;
    this.styled = undefined;
    this.markdown?.invalidate();
  }

  render(width: number): ReadonlyArray<string> {
    const height = Math.floor(this.options.height());
    if (width <= 0 || !Number.isFinite(height) || height <= 0) {
      return [];
    }
    const { theme, keybindings } = this.options;

    const framed = height > frameRows;
    const inner = framed ? innerWidth(width) : width;
    if (framed && this.help) {
      return keyHelp(theme, width, keybindings, this.hints()).slice(0, height);
    }
    this.wrap(inner);
    if (this.jump) {
      this.jump = false;
      const first = this.matches.findIndex(
        (match) => this.rowOf(match) >= this.offset,
      );
      this.current = this.matches.length ? Math.max(0, first) : -1;
      this.wrapWidth = -1;
      this.wrap(inner);
      this.seek();
    }
    this.pageRows = framed ? height - frameRows : height;
    const total = this.rows.length;
    this.offset = Math.max(0, Math.min(this.offset, total - this.pageRows));
    const body = this.rows.slice(this.offset, this.offset + this.pageRows);
    if (!framed) {
      return body.map((row) => fit(row, width));
    }
    const g = glyphs();
    const end = Math.min(total, this.offset + this.pageRows);
    const range = total ? `${this.offset + 1}${g.range}${end} / ${total}` : '';
    const hunks = this.hunkRows();
    // The last hunk is the current one once the view can scroll no further, since the last one may start below any reachable offset.
    const reachable = Math.max(0, total - this.pageRows);
    const at =
      this.offset > 0 && this.offset >= reachable
        ? hunks.length - 1
        : hunks.findLastIndex((row) => row <= this.offset);
    return frame(
      theme,
      width,
      total ? body : [styles(theme).meta('Nothing to show.')],
      {
        title: this.title,
        badge: this.typing
          ? hintText(
              keybindings,
              [
                {
                  binding: 'tui.select.confirm',
                  action: 'search',
                  priority: 2,
                },
                { binding: 'tui.select.cancel', action: 'cancel', priority: 2 },
              ],
              inner,
              theme,
            )
          : hunks.length && total
            ? `hunk ${Math.max(0, at) + 1}/${hunks.length} ${g.dot} ${range}`
            : range,
        footer: (room) =>
          this.typing
            ? inputRow(this.input, room, this.status())
            : hintText(keybindings, this.hints(), room, theme),
        scroll: { first: 0, rows: this.pageRows, offset: this.offset, total },
      },
    );
  }

  handleInput(data: string): void {
    const { keybindings, done, requestRender } = this.options;
    if (this.typing) {
      if (keybindings.matches(data, 'tui.select.cancel')) {
        this.typing = false;
        this.input.focused = false;
        this.search(this.before);
      } else if (keybindings.matches(data, 'tui.select.confirm')) {
        this.typing = false;
        this.input.focused = false;
        this.search(this.input.getValue());
      } else {
        const previous = this.input.getValue();
        this.input.handleInput(data);
        if (this.input.getValue() !== previous) {
          this.search(this.input.getValue());
        }
      }
      requestRender();
      return;
    }
    if (this.help) {
      this.help = false;
      requestRender();
      return;
    }
    if (keybindings.matches(data, 'tui.select.cancel')) {
      if (this.query) {
        this.search('');
        requestRender();
        return;
      }
      done();
      return;
    }
    const key = printableKey(data);
    if (key === '/') {
      this.typing = true;
      this.before = this.query;
      this.input.setValue('');
      this.input.focused = true;
      requestRender();
      return;
    }
    if (helpRequested(data)) {
      this.help = true;
      requestRender();
      return;
    }
    if ((key === 'n' || key === 'N') && this.matches.length) {
      const count = this.matches.length;
      this.current = (this.current + (key === 'n' ? 1 : count - 1)) % count;
      this.wrapWidth = -1;
      this.seek();
      requestRender();
      return;
    }
    if (key === ']' || key === '[') {
      const hunks = this.hunkRows();
      const target =
        key === ']'
          ? hunks.find((row) => row > this.offset)
          : hunks.findLast((row) => row < this.offset);
      if (target !== undefined) {
        this.offset = Math.max(
          0,
          Math.min(target, this.rows.length - this.pageRows),
        );
        requestRender();
      }
      return;
    }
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
