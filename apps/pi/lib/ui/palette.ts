import type { Theme } from '@earendil-works/pi-coding-agent';
import { fuzzyFilter, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import type {
  Component,
  Focusable,
  KeybindingsManager,
} from '@earendil-works/pi-tui';

import { divider, frame, frameRows, innerWidth } from './frame.ts';
import { hintText } from './key-hints.ts';
import type { KeyHint } from './key-hints.ts';
import { columns, fit, middle, split } from './layout.ts';
import { styles } from './style.ts';
import { inputRow, textInput } from './text-input.ts';
import { glyphs } from './tokens.ts';
import { WrappedList } from './wrapped-list.ts';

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
  private readonly list = new WrappedList();
  private wide = false;
  private preview = true;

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

    const items = this.matches();
    const [listCells, previewCells] = paired
      ? split(inner, listShare, previewGap)
      : [inner, 0];
    const listed = this.list.render(
      theme,
      listCells,
      items.map(({ source, name, description }) => ({
        mark: s.meta(source.padEnd(sourceCells)),
        label: name,
        description,
        truncate: true,
      })),
      listRoom,
    );
    const list = items.length
      ? listed.lines
      : [fit(s.meta('No matching items'), listCells)];

    const rows = paired
      ? columns(
          [
            { lines: list, width: listCells },
            {
              lines: this.previewLines(items[this.list.selected], previewCells),
              width: previewCells,
            },
          ],
          ` ${s.chrome(g.side)} `,
          listRoom,
        )
      : Array.from({ length: listRoom }, (_, row) => list[row] ?? '');
    const hints: ReadonlyArray<KeyHint> = [
      { text: 'type to filter' },
      { binding: ['tui.select.up', 'tui.select.down'], action: 'move' },
      // Narrow terminals have no preview pane, so Tab opens the full text instead.
      this.wide
        ? { binding: 'tui.input.tab', action: 'preview', priority: 1 }
        : { binding: 'tui.input.tab', action: 'details', priority: 1 },
      { binding: 'tui.select.confirm', action: 'insert', priority: 2 },
      { binding: 'tui.select.cancel', action: 'close', priority: 2 },
    ];
    return frame(theme, size, [inputRow(this.input, inner), divider, ...rows], {
      title: `${g.icon.search}Commands`,
      badge: items.length
        ? `${this.list.selected + 1} / ${items.length}`
        : '0 results',
      footer: (room) => hintText(keybindings, hints, room, theme),
      scroll: {
        first: headRows,
        ...(items.length
          ? listed.scroll
          : { rows: listRoom, offset: 0, total: 0 }),
      },
    });
  }

  handleInput(data: string) {
    const { keybindings, done, requestRender } = this.options;
    const items = this.matches();

    if (keybindings.matches(data, 'tui.select.cancel')) {
      done({ action: 'cancel' });
      return;
    }
    if (keybindings.matches(data, 'tui.input.tab')) {
      const item = items[this.list.selected];
      if (this.wide) {
        this.preview = !this.preview;
      } else if (item) {
        done({ action: 'details', item });
        return;
      }
    } else if (keybindings.matches(data, 'tui.select.confirm')) {
      const item = items[this.list.selected];
      if (item) {
        done({ action: 'insert', item });
      }
      return;
    } else if (!this.list.navigate(keybindings, data, items.length, true)) {
      const previous = this.input.getValue();
      this.input.handleInput(data);
      if (this.input.getValue() !== previous) {
        this.list.reset();
      }
    }
    requestRender();
  }
}
