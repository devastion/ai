import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  fuzzyFilter,
  matchesKey,
  wrapTextWithAnsi,
} from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
} from '@earendil-works/pi-tui';

import { divider, frame, frameRows, innerWidth } from './frame.ts';
import { hintText, printableKey } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { columns, middle, split } from './layout.ts';
import { ListCursor, listRows } from './list.ts';
import { styles } from './style.ts';
import { inputRow, textInput } from './text-input.ts';
import { glyphs } from './tokens.ts';

export type Item = {
  name: string;
  description: string;
  source: string;
  path: string;
  text: string;
};
export type PaletteAction = 'insert' | 'details' | 'cancel';

export interface PaletteOptions {
  items: ReadonlyArray<Item>;
  keybindings: KeybindingsManager;
  theme: Theme;

  height: () => number;
  requestRender: () => void;
  done: (value: { action: PaletteAction; item?: Item }) => void;
}

const widest = 110;

const previewFrom = 78;
const previewGap = 3;
const listShare = 0.55;

const headRows = 2;
const fewestRows = 6;
const mostRows = 22;

const sourceCells = 9;

export class Palette implements Component, Focusable {
  readonly capturesViewportInput = true;
  private readonly options: PaletteOptions;
  private readonly input;
  private readonly cursor = new ListCursor();
  private page = 1;
  private wide = false;
  private preview = true;
  private normalMode = false;

  constructor(options: PaletteOptions) {
    this.options = options;
    this.input = textInput(
      options.theme,
      'Search commands, prompts and skills',
    );
  }
  get focused() {
    return this.input.focused;
  }
  set focused(value: boolean) {
    this.input.focused = value;
  }
  invalidate() {
    this.input.invalidate();
  }

  private matches() {
    return fuzzyFilter(
      [...this.options.items],
      this.input.getValue(),
      (item) => item.text,
    );
  }

  private previewLines(item: Item | undefined, width: number): Array<string> {
    if (!item) {
      return [];
    }
    const s = styles(this.options.theme);
    return [
      s.title(`/${item.name}`),
      '',
      ...item.description
        .split('\n')
        .flatMap((line) => wrapTextWithAnsi(line, Math.max(1, width))),
      '',
      s.meta(item.source),
      s.meta(middle(item.path, width)),
    ];
  }

  render(width: number): Array<string> {
    const { theme, keybindings } = this.options;
    const g = glyphs();
    const s = styles(theme);
    const size = Math.min(widest, width);
    const inner = innerWidth(size);
    this.wide = size >= previewFrom;
    const paired = this.wide && this.preview;
    const height = Math.max(
      fewestRows,
      Math.min(mostRows, Math.floor(this.options.height())),
    );
    const listRoom = Math.max(1, height - frameRows - headRows);

    this.page = Math.max(1, Math.floor(listRoom / 2));
    const items = this.matches();
    this.cursor.clamp(items.length, this.page);
    const { selected, offset } = this.cursor;
    const [listCells, previewCells] = paired
      ? split(inner, listShare, previewGap)
      : [inner, 0];
    const list = listRows(theme, listCells, {
      items: items.map(({ source, name, description }) => ({
        mark: s.meta(source.padEnd(sourceCells)),
        label: name,
        description,
      })),
      selected,
      offset,
      rows: this.page,
      stacked: true,
      empty: 'No matching items',
    });

    const rows = paired
      ? columns(
          [
            { lines: list, width: listCells },
            {
              lines: this.previewLines(items[selected], previewCells),
              width: previewCells,
            },
          ],
          ` ${s.chrome(g.side)} `,
          listRoom,
        )
      : Array.from({ length: listRoom }, (_, row) => list[row] ?? '');
    const confirm = {
      binding: 'tui.select.confirm',
      action: 'insert',
      priority: 2,
    } as const;
    const hints: ReadonlyArray<KeyHint> = this.normalMode
      ? [
          { key: 'i', action: 'filter', priority: 1 },
          { key: 'j/k', action: 'move' },
          confirm,
          { key: '/', action: 'details', priority: 1 },
          { key: 'esc', action: 'close', priority: 2 },
        ]
      : [
          { text: 'type to filter' },
          { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
          ...(this.wide ? [{ key: 'tab', action: 'preview' }] : []),
          confirm,
          { key: 'esc', action: 'normal', priority: 1 },
        ];
    return frame(theme, size, [inputRow(this.input, inner), divider, ...rows], {
      title: `${g.icon.search}Commands`,
      badge: items.length ? `${selected + 1} / ${items.length}` : '0 results',
      footer: (room) => hintText(keybindings, hints, room, theme),
      scroll: {
        first: headRows,
        rows: listRoom,
        offset: offset * 2,
        total: items.length * 2,
      },
    });
  }
  handleInput(data: string) {
    const { keybindings, done, requestRender } = this.options;
    const items = this.matches();

    const escape = matchesKey(data, 'escape');
    const key = printableKey(data);
    if (escape && !this.normalMode) {
      this.normalMode = true;
    } else if (escape || keybindings.matches(data, 'tui.select.cancel')) {
      return done({ action: 'cancel' });
    } else if (this.normalMode && key === 'i') {
      this.normalMode = false;
    } else if (this.normalMode && key === '/') {
      const item = items[this.cursor.selected];
      if (item) {
        done({ action: 'details', item });
      }
      return;
    } else if (this.normalMode && (key === 'j' || key === 'k')) {
      this.cursor.move(key === 'j' ? 1 : -1, items.length);
    } else if (
      this.cursor.navigate(
        keybindings,
        data,
        items.length,
        this.page,
        !this.normalMode,
      )
    ) {
      // Filtering consumed the key.
    } else if (keybindings.matches(data, 'tui.select.confirm')) {
      const item = items[this.cursor.selected];
      if (item) {
        done({ action: 'insert', item });
      }
      return;
    } else if (data === '\t' && this.wide) {
      this.preview = !this.preview;
    } else if (this.normalMode) {
      return;
    } else {
      const previous = this.input.getValue();
      this.input.handleInput(data);
      if (previous === this.input.getValue()) {
        return;
      }
      this.cursor.reset();
    }
    this.invalidate();
    requestRender();
  }
}
