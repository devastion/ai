import { isRecord } from '@devastion/shared/json';
import {
  AssistantMessageComponent,
  ToolExecutionComponent,
  UserMessageComponent,
} from '@earendil-works/pi-coding-agent';
import { sliceByColumn, visibleWidth } from '@earendil-works/pi-tui';
import type { Component, TuiMouseEvent } from '@earendil-works/pi-tui';

import { redactionMarker } from '../../lib/secrets.ts';
import { cleanText } from '../../lib/text.ts';
import { glyphs } from '../../lib/ui/tokens.ts';
import { cellsFor } from './cells.ts';
import type { Cell } from './cells.ts';
import type { Block } from './transcript.ts';

type Source = { id: string } | { user: string };
type Button = { label: string; key: string };
type Hit = { cell: Cell; key: string; start: number; end: number; row: number };
type Options = {
  resolve: (source: Source) => Block | undefined;
  duration: (id: string) => string | undefined;
  run: (cell: Cell, key: string, copied: () => void) => void;
  paint: (text: string, muted: boolean) => string;
  redraw: () => void;
};

function sourceOf(component: Component): Source | undefined {
  if (!isRecord(component)) {
    return;
  }
  if (typeof component.toolCallId === 'string') {
    return { id: `tool:${component.toolCallId}` };
  }
  const message = component.lastMessage;
  if (
    isRecord(message) &&
    typeof message.timestamp === 'number' &&
    !component.isStreaming
  ) {
    return { id: `assistant:${message.timestamp}` };
  }
  if (typeof component.text === 'string') {
    return { user: component.text };
  }
}

function buttons(cell: Cell): Array<Button> {
  const result =
    cell.kind === 'file'
      ? [
          { label: 'Open', key: 'e' },
          { label: 'Copy', key: 'a' },
        ]
      : [{ label: 'Copy', key: 'y' }];
  if (cell.kind === 'table') {
    result.push({ label: 'TSV', key: 't' });
  }
  if (cell.kind === 'code') {
    if (
      ['bash', 'sh', 'zsh', 'shell'].includes(cell.language) &&
      !redactionMarker.test(cell.text)
    ) {
      result.push({ label: 'Prepare', key: 'r' });
    } else {
      result.push({ label: 'Edit', key: 'e' });
    }
  }
  if (cell.kind === 'tool' && cell.block.tool?.error && cell.text) {
    result.push({ label: 'Explain', key: '?' });
  }
  result.push({
    label: glyphs().set === 'ascii' ? glyphs().ellipsis : '⋯',
    key: '',
  });
  return result;
}

function locate(block: Block, rows: Array<string>) {
  const [whole, ...parts] = cellsFor(block);
  const cells = rows.map(() => whole);
  const files: Array<Hit> = [];
  let cursor = 0;
  const normalize = (text: string) =>
    text.replaceAll(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const words = rows.map(normalize);
  for (const cell of parts) {
    if (cell.kind === 'file') {
      if (files.some((hit) => hit.cell.text === cell.text)) {
        continue;
      }
      for (const [row, line] of rows.entries()) {
        let at = line.indexOf(cell.text);
        while (at >= 0) {
          const start = visibleWidth(line.slice(0, at));
          files.push({
            cell,
            key: 'e',
            row,
            start,
            end: start + visibleWidth(cell.text),
          });
          at = line.indexOf(cell.text, at + cell.text.length);
        }
      }
      continue;
    }
    const code = cell.kind === 'code';
    const needle = normalize(cell.text).slice(0, 20);
    const start = rows.findIndex((line, i) => {
      if (i < cursor) {
        return false;
      }
      if (code) {
        return line.trimStart().startsWith('```');
      }
      const word = words[i];
      return Boolean(
        word && needle && (word.includes(needle) || needle.startsWith(word)),
      );
    });
    if (start < 0) {
      continue;
    }
    let end = start + 1;
    if (code) {
      while (end < rows.length && rows[end]?.trim() !== '```') {
        end++;
      }
      end++;
    } else {
      while (
        end < rows.length &&
        rows[end]?.trim() &&
        !rows[end]?.trimStart().startsWith('```')
      ) {
        end++;
      }
    }
    cells.fill(cell, start, end);
    cursor = code ? end : start + 1;
  }
  return { cells, files };
}

export function installLiveCells(options: Options) {
  let active:
    | { component: Component; cell: Cell; row: number; copied?: boolean }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const layouts = new WeakMap<
    Component,
    {
      source: ReadonlyArray<string>;
      rows: Array<string>;
      targets?: ReturnType<typeof locate>;
      hits: Array<Hit>;
      base: ReadonlyArray<string>;
      duration?: string;
      width: number;
    }
  >();
  function clear() {
    if (!active) {
      return;
    }
    active = undefined;
    options.redraw();
  }
  function render(
    component: Component,
    lines: ReadonlyArray<string>,
    width: number,
  ) {
    const source = sourceOf(component);
    if (!source || !lines.length) {
      return lines;
    }
    const duration = 'id' in source ? options.duration(source.id) : undefined;
    let layout = layouts.get(component);
    if (
      !layout ||
      layout.source !== lines ||
      layout.width !== width ||
      layout.duration !== duration
    ) {
      const rows = lines.map(cleanText);
      let base = lines;
      if (!('id' in source && source.id.startsWith('tool:'))) {
        base = lines.map((line, i) => {
          if (
            duration &&
            i === lines.length - 1 &&
            width > duration.length + 2
          ) {
            const prefix = sliceByColumn(line, 0, width - duration.length - 1);
            return (
              prefix +
              ' '.repeat(
                Math.max(0, width - duration.length - 1 - visibleWidth(prefix)),
              ) +
              options.paint(duration, true)
            );
          }
          if (!/^\s*```[\w.+-]*\s*$/u.test(rows[i] ?? '')) {
            return line;
          }
          const { rule } = glyphs();
          return line.replace(/```([\w.+-]*)/u, (_, language: string) =>
            language
              ? `${rule.repeat(2)} ${language} ${rule.repeat(2)}`
              : rule.repeat(20),
          );
        });
      }
      layout = { source: lines, rows, hits: [], base, duration, width };
      layouts.set(component, layout);
      if (active?.component === component) {
        active = undefined;
      }
    }
    layout.hits = [];
    if (active?.component !== component) {
      return layout.base;
    }
    const { row, cell, copied } = active;
    const line = layout.base[row];
    if (line === undefined) {
      return layout.base;
    }
    const space = width - visibleWidth(cleanText(line).trimEnd()) - 1;
    const choices = copied
      ? [{ label: `${glyphs().check} Copied`, key: '' }]
      : buttons(cell);
    const size = () =>
      choices.reduce((n, item) => n + visibleWidth(item.label) + 3, 0);
    while (choices.length > 1 && size() > space) {
      choices.splice(choices.length - 2, 1);
    }
    if (size() > space) {
      return layout.base;
    }
    let x = width - size();
    let rail = '';
    for (const { label, key } of choices) {
      const text = `[${label}]`;
      const end = x + visibleWidth(text);
      if (!copied) {
        layout.hits.push({ cell, key, start: x, end, row });
      }
      rail += options.paint(text, false) + ' ';
      x = end + 1;
    }
    const output = [...layout.base];
    const prefix = sliceByColumn(line, 0, width - size());
    output[row] =
      prefix +
      ' '.repeat(Math.max(0, width - size() - visibleWidth(prefix))) +
      rail;
    return output;
  }
  function mouse(component: Component, event: TuiMouseEvent) {
    const layout = layouts.get(component);
    const source = sourceOf(component);
    if (!layout || !source || event.width !== layout.width) {
      return;
    }
    if (event.type === 'drag' || event.type === 'wheel') {
      return clear();
    }
    const click = event.type === 'click' && event.button === 'left';
    if (!click && event.type !== 'move' && event.type !== 'press') {
      return;
    }
    if (!layout.targets) {
      const block = options.resolve(source);
      if (!block) {
        return clear();
      }
      layout.targets = locate(block, layout.rows);
    }
    const contains = (hit: Hit) =>
      hit.row === event.y && event.x >= hit.start && event.x < hit.end;
    const button =
      active?.component === component && layout.hits.find(contains);
    const hit = button || layout.targets.files.find(contains);
    if (click && hit) {
      const current = active;
      options.run(hit.cell, hit.key, () => {
        if (!current || current !== active) {
          return;
        }
        current.copied = true;
        clearTimeout(timer);
        timer = setTimeout(clear, 1500);
        options.redraw();
      });
      return { handled: true };
    }
    if (button) {
      return;
    }
    const cell = layout.targets.cells[event.y];
    if (!cell) {
      return clear();
    }
    if (active?.component === component && active.cell === cell) {
      return;
    }
    clearTimeout(timer);
    let row = layout.targets.cells.indexOf(cell);
    if (cell.start === 0) {
      row = event.y;
    }
    if (
      visibleWidth(layout.rows[row]?.trimEnd() ?? '') > event.width - 7 &&
      !layout.rows[row - 1]?.trim() &&
      row > 0
    ) {
      row--;
    }
    active = { component, cell, row };
    options.redraw();
  }
  function wrap(proto: Component) {
    // oxlint-disable-next-line typescript/unbound-method
    const original = proto.render;
    // oxlint-disable-next-line typescript/unbound-method
    const previous = proto.handleMouse;
    const own = Object.hasOwn(proto, 'handleMouse');
    function draw(this: Component, width: number) {
      return render(this, original.call(this, width), width);
    }
    function handle(this: Component, event: TuiMouseEvent) {
      return mouse(this, event) ?? previous?.call(this, event);
    }
    proto.render = draw;
    proto.handleMouse = handle;
    return () => {
      if (proto.render === draw) {
        proto.render = original;
      }
      if (proto.handleMouse === handle) {
        if (own && previous) {
          proto.handleMouse = previous;
        } else {
          delete proto.handleMouse;
        }
      }
    };
  }
  const restore = [
    AssistantMessageComponent,
    UserMessageComponent,
    ToolExecutionComponent,
  ].map((type) => wrap(type.prototype));
  return () => {
    clearTimeout(timer);
    active = undefined;
    for (const undo of restore) {
      undo();
    }
  };
}
