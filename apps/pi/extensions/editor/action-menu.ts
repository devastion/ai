import { getSelectListTheme } from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  matchesKey,
  SelectList,
  truncateToWidth,
} from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';

import { describeShellCommand } from '../../lib/shell-summary.ts';
import { ruleLine, ruleRoom } from '../../lib/ui/frame.ts';
import { joinFitting } from '../../lib/ui/layout.ts';
import { styles } from '../../lib/ui/style.ts';
import { glyphs } from '../../lib/ui/tokens.ts';
import { actionsFor, cellTitle } from './actions.ts';
import type { Action, Actions } from './actions.ts';
import { cellsFor } from './cells.ts';
import type { Cell } from './cells.ts';
import { modalKey, printable } from './prompt.ts';
import { Text } from './text.ts';
import type { Block } from './transcript.ts';

function preview(cell: Cell, summarize = false) {
  const command = cell.kind === 'tool' ? cell.block.tool?.command : undefined;
  const value =
    command === undefined
      ? cell.text
      : summarize
        ? describeShellCommand(command)
        : command;
  return value.slice(0, 180).replaceAll(/\s+/gu, ' ').trim();
}

export class ActionMenu implements Component {
  readonly #cells: Array<Cell>;
  readonly #blocks: () => ReadonlyArray<Block>;
  readonly #actions: Actions;
  readonly #close: (target?: Cell) => void;
  readonly #height: () => number;
  readonly #theme: () => Theme;
  #current?: Cell;
  #choices: Array<Action> = [];
  #query = '';
  #filtering = false;
  #list: SelectList;
  #selected = 0;

  constructor(options: {
    blocks: () => ReadonlyArray<Block>;
    current?: Cell;
    actions: Actions;
    close: (target?: Cell) => void;
    height: () => number;

    theme: () => Theme;
  }) {
    this.#theme = options.theme;
    this.#actions = options.actions;
    this.#height = options.height;
    this.#current = options.current;
    this.#close = options.close;
    this.#blocks = options.blocks;
    this.#cells = options.current
      ? []
      : options.blocks().flatMap(cellsFor).reverse();
    this.#list = this.#build();
  }

  #build() {
    const needle = this.#query.toLowerCase();
    const cell = this.#current;
    this.#choices = cell ? actionsFor(cell, this.#actions) : [];
    const items = cell
      ? this.#choices.map(({ key, label }) => ({
          label: `${key}  ${label}`,
          value: key,
        }))
      : this.#cells.flatMap((item, index) => {
          const label = cellTitle(item);
          if (
            needle &&
            !label.toLowerCase().includes(needle) &&
            !item.text.toLowerCase().includes(needle) &&
            !item.block.tool?.command?.toLowerCase().includes(needle)
          ) {
            return [];
          }
          return [
            { label, value: String(index), description: preview(item, true) },
          ];
        });
    const list = new SelectList(
      items,
      Math.max(1, Math.min(12, this.#height() - 3)),
      getSelectListTheme(),
    );
    list.onCancel = () => {
      if (this.#current && this.#cells.length) {
        this.#current = undefined;
        this.#list = this.#build();
        this.#list.setSelectedIndex(this.#selected);
      } else {
        this.#close();
      }
    };
    list.onSelect = ({ value }) => {
      if (cell) {
        this.#run(value);
      } else {
        this.#current = this.#target();
        this.#selected = items.findIndex((item) => item.value === value);
        this.#list = this.#build();
      }
    };
    return list;
  }

  #target() {
    const cell =
      this.#current ?? this.#cells[Number(this.#list.getSelectedItem()?.value)];
    if (!cell) {
      return undefined;
    }
    const block = this.#blocks().find((item) => item.id === cell.block.id);
    if (block === cell.block) {
      return cell;
    }
    return (
      block &&
      cellsFor(block).find(
        (item) => item.kind === cell.kind && item.start === cell.start,
      )
    );
  }

  #run(key: string) {
    const cell = this.#target();
    if (!cell) {
      return;
    }
    const choices = actionsFor(cell, this.#actions);
    const action = choices.find((item) => item.key === key);
    if (action) {
      this.#close();
      action.run();
    }
  }

  handleInput(data: string) {
    const key = modalKey(data);
    if (this.#filtering) {
      if (matchesKey(data, 'escape') || matchesKey(data, 'ctrl+c')) {
        this.#filtering = false;
        this.#query = '';
      } else if (matchesKey(data, 'enter')) {
        this.#filtering = false;
        return;
      } else if (matchesKey(data, 'backspace')) {
        this.#query = this.#query.slice(
          0,
          new Text(this.#query).step(this.#query.length, -1),
        );
      } else if (printable(data)) {
        this.#query += printable(data);
      } else {
        this.#list.handleInput(data);
        return;
      }
      this.#list = this.#build();
    } else if (key === 'Y' && this.#current) {
      this.#run(this.#current.kind === 'tool' ? 'o' : 'y');
    } else if (key === ' ' && this.#target()) {
      this.#close(this.#target());
    } else if (!this.#current && key === '/') {
      this.#filtering = true;
    } else if (
      this.#current
        ? this.#choices.some((item) => item.key === key)
        : key === 'y' || key === 'p'
    ) {
      this.#run(key);
    } else {
      this.#list.handleInput(data);
    }
  }

  invalidate() {
    this.#list.invalidate();
  }

  render(width: number) {
    if (this.#current) {
      const target = this.#target();
      if (target && target !== this.#current) {
        const selected = this.#list.getSelectedItem()?.value;
        this.#current = target;
        this.#list = this.#build();
        this.#list.setSelectedIndex(
          this.#choices.findIndex((choice) => choice.key === selected),
        );
      }
    }
    const theme = this.#theme();
    const g = glyphs();
    const s = styles(theme);
    const dot = s.chrome(` ${g.dot} `);
    const title = this.#current
      ? s.title(cellTitle(this.#current)) + dot + s.meta(preview(this.#current))
      : s.title('Cells') +
        (this.#query || this.#filtering
          ? s.meta(`  /${this.#query}${this.#filtering ? g.caret : ''}`)
          : '');
    const hints: ReadonlyArray<readonly [key: string, action: string]> =
      this.#filtering
        ? [
            ['Enter', 'finish filter'],
            ['Esc', 'clear'],
          ]
        : this.#current
          ? [
              ['Enter', 'select'],
              ['Space', 'jump'],
              ['Esc', 'back'],
            ]
          : [
              ['/', 'filter'],
              ['Enter', 'actions'],
              ['Space', 'jump'],
              ['y', 'copy'],
              ['p', 'insert'],
              ['Esc', 'back'],
            ];
    return [
      ruleLine(theme, width, { left: title }),
      ...this.#list.render(width),
      ruleLine(theme, width, {
        left: joinFitting(
          hints.map(([key, action], index) => ({
            text: `${s.accent(key)} ${s.meta(action)}`,

            priority: index === hints.length - 1 ? 1 : 0,
          })),
          ruleRoom(width),
          dot,
        ),
      }),
    ].map((line) => truncateToWidth(line, width, ''));
  }
}
