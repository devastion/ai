import {
  getLanguageFromPath,
  highlightCode,
} from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  replaceControlCharacters,
  sliceByColumn,
  stripTerminalSequences,
  visibleWidth,
} from '@earendil-works/pi-tui';
import { diffWordsWithSpace } from 'diff';

import { hardWrap, sliceCells } from './layout.ts';
import { markRow } from './search.ts';
import type { Mark } from './search.ts';

type DiffKind = 'context' | 'added' | 'removed' | 'hunk' | 'meta';

interface DiffLine {
  kind: DiffKind;
  text: string;

  number?: number;
}

interface Hunk {
  path: string | undefined;
  lines: Array<DiffLine>;
}

interface StyledLine {
  line: DiffLine;
  styled: string;
}

const longestStyled = 2000;
const largestHighlighted = 64 * 1024;

const leastShared = 0.3;

function clean(line: string): string {
  return replaceControlCharacters(
    stripTerminalSequences(line.replace(/\r$/u, '')).replaceAll('\t', '    '),
  ).replaceAll(/\p{Bidi_Control}/gu, '�');
}

function headerPath(header: string): string | undefined {
  const path = header
    .slice(4)
    .split('\t', 1)[0]
    ?.trim()
    .replaceAll(/^"|"$/gu, '');
  return path === '/dev/null' ? undefined : path?.replace(/^[ab]\//u, '');
}

export function parseDiff(patch: string): Array<Hunk> {
  let path: string | undefined;
  let hunk: Hunk = { path, lines: [] };
  const hunks = [hunk];
  let oldLine = 0;
  let newLine = 0;
  let oldLeft = 0;
  let newLeft = 0;

  let parents = 0;
  for (const raw of patch ? patch.split('\n') : []) {
    const text = clean(raw);
    const add = (line: DiffLine) => hunk.lines.push(line);
    if (oldLeft > 0 || newLeft > 0) {
      const body = text.slice(1);
      if (text.startsWith('+')) {
        add({ kind: 'added', text: body, number: newLine++ });
        newLeft--;
        continue;
      }
      if (text.startsWith('-')) {
        add({ kind: 'removed', text: body, number: oldLine++ });
        oldLeft--;
        continue;
      }
      if (text.startsWith(' ') || !text) {
        add({ kind: 'context', text: body, number: newLine++ });
        oldLine++;
        oldLeft--;
        newLeft--;
        continue;
      }
      if (text.startsWith('\\')) {
        add({ kind: 'meta', text });
        continue;
      }

      oldLeft = 0;
      newLeft = 0;
    }
    const header =
      /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(text) ?? undefined;
    const combined = /^(@{3,}) /u.exec(text)?.[1];
    if (header || combined) {
      hunk = { path, lines: [{ kind: 'hunk', text }] };
      hunks.push(hunk);
      parents = combined ? combined.length - 1 : 0;
      oldLine = Number(header?.[1] ?? 0);
      oldLeft = header ? Number(header[2] ?? 1) : 0;
      newLine = Number(header?.[3] ?? 0);
      newLeft = header ? Number(header[4] ?? 1) : 0;
      continue;
    }
    if (parents && !text.startsWith('diff ')) {
      const marks = new Set(text.slice(0, parents));
      add({
        kind: marks.has('+') ? 'added' : marks.has('-') ? 'removed' : 'context',
        text: text.slice(parents),
      });
      continue;
    }
    if (text.startsWith('diff ')) {
      path = undefined;
      parents = 0;
    } else if (text.startsWith('--- ') || text.startsWith('+++ ')) {
      path = headerPath(text) ?? path;
    }
    add({ kind: 'meta', text });
  }
  return hunks.filter(({ lines }) => lines.length);
}

function highlighted(
  lines: ReadonlyArray<DiffLine>,
  language: string | undefined,
): Map<DiffLine, string> {
  const size = lines.reduce((sum, { text }) => sum + text.length + 1, 0);
  if (
    !language ||
    size > largestHighlighted ||
    lines.some(({ text }) => text.length > longestStyled)
  ) {
    return new Map();
  }
  const rows = highlightCode(
    lines.map(({ text }) => text).join('\n'),
    language,
  );
  return new Map(
    lines.flatMap((line, index) => {
      const row = rows[index];
      return row !== undefined && stripTerminalSequences(row) === line.text
        ? [[line, row] as const]
        : [];
    }),
  );
}

type Change = readonly [start: number, end: number];

function wordChanges(
  before: string,
  after: string,
): readonly [Array<Change>, Array<Change>] | undefined {
  if (Math.max(before.length, after.length) > longestStyled) {
    return undefined;
  }
  const removed: Array<Change> = [];
  const added: Array<Change> = [];
  let left = 0;
  let right = 0;
  let shared = 0;
  for (const part of diffWordsWithSpace(before, after)) {
    const cells = visibleWidth(part.value);
    if (part.removed) {
      removed.push([left, left + cells]);
      left += cells;
    } else if (part.added) {
      added.push([right, right + cells]);
      right += cells;
    } else {
      shared += part.value.trim().length;
      left += cells;
      right += cells;
    }
  }
  const longest = Math.max(before.trim().length, after.trim().length);
  return shared >= longest * leastShared ? [removed, added] : undefined;
}

function changedWords(lines: ReadonlyArray<DiffLine>) {
  const changes = new Map<DiffLine, ReadonlyArray<Change>>();
  let at = 0;
  const run = (kind: DiffKind) => {
    const start = at;
    while (lines[at]?.kind === kind) {
      at++;
    }
    return lines.slice(start, at);
  };
  while (at < lines.length) {
    const removed = run('removed');
    const added = run('added');
    if (!removed.length && !added.length) {
      at++;
    } else if (removed.length === added.length) {
      for (const [index, before] of removed.entries()) {
        const after = added[index];
        const words = after && wordChanges(before.text, after.text);
        if (words) {
          changes.set(before, words[0]);
          changes.set(after, words[1]);
        }
      }
    }
  }
  return changes;
}

const tones = {
  added: 'toolDiffAdded',
  removed: 'toolDiffRemoved',
  context: 'toolDiffContext',
  hunk: 'accent',
  meta: 'muted',
} as const;

export function styleDiff(
  theme: Theme,
  hunks: ReadonlyArray<Hunk>,
): Array<StyledLine> {
  return hunks.flatMap(({ path, lines }) => {
    const language = path === undefined ? undefined : getLanguageFromPath(path);
    const syntax = new Map([
      ...highlighted(
        lines.filter(({ kind }) => kind === 'context' || kind === 'removed'),
        language,
      ),
      ...highlighted(
        lines.filter(({ kind }) => kind === 'context' || kind === 'added'),
        language,
      ),
    ]);
    const changes = changedWords(lines);
    return lines.map((line) => {
      const { kind, text } = line;
      const base = syntax.get(line) ?? theme.fg(tones[kind], text);
      let styled = '';
      let column = 0;

      for (const [start, end] of changes.get(line) ?? []) {
        styled +=
          sliceCells(base, column, start - column) +
          theme.style(sliceByColumn(text, start, end - start), {
            fg: tones[kind],
            inverse: true,
          });
        column = end;
      }
      return {
        line,
        styled: column
          ? styled + sliceCells(base, column, visibleWidth(text) - column)
          : base,
      };
    });
  });
}

const signs = { added: '+', removed: '-', context: ' ' } as const;
const backgrounds = {
  added: 'toolSuccessBg',
  removed: 'toolErrorBg',
} as const;

export interface DiffRow {
  row: string;
  line: number;
  from: number;
  to: number;
  hunk: boolean;
}

export function diffLayout(
  theme: Theme,
  lines: ReadonlyArray<StyledLine>,
  width: number,
  marks?: ReadonlyMap<number, ReadonlyArray<Mark>>,
): Array<DiffRow> {
  const digits = String(
    lines.reduce((most, { line }) => Math.max(most, line.number ?? 0), 0),
  ).length;

  const numbered = width >= digits + 23;
  const signed = width > 1;
  return lines.flatMap(({ line, styled }, at) => {
    const { kind, text, number } = line;
    const lineMarks = marks?.get(at);
    if (kind === 'hunk' || kind === 'meta') {
      let from = 0;
      return hardWrap(text, width).map((row) => {
        const start = from;
        from += row.length;
        return {
          row: markRow(
            theme,
            theme.fg(tones[kind], row),
            row,
            start,
            lineMarks,
          ),
          line: at,
          from: start,
          to: from,
          hunk: kind === 'hunk',
        };
      });
    }
    const sign = signs[kind];
    const label = numbered
      ? `${String(number ?? '').padStart(digits)} ${sign} `
      : signed
        ? sign
        : '';
    const room = Math.max(1, width - label.length);
    let column = 0;
    let from = 0;
    return hardWrap(text, room).map((row, index) => {
      const cells = visibleWidth(row);
      const start = from;
      from += row.length;

      const body = markRow(
        theme,
        text.length > longestStyled
          ? theme.fg(tones[kind], row)
          : sliceCells(styled, column, cells),
        row,
        start,
        lineMarks,
      );
      column += cells;
      const gutter = theme.fg(
        tones[kind],
        index ? ' '.repeat(label.length) : label,
      );
      const place = { line: at, from: start, to: from, hunk: false };
      if (kind === 'context') {
        return { ...place, row: gutter + body };
      }

      return {
        ...place,
        row: theme.bg(
          backgrounds[kind],
          gutter + body + ' '.repeat(Math.max(0, room - cells)),
        ),
      };
    });
  });
}

export function diffRows(
  theme: Theme,
  lines: ReadonlyArray<StyledLine>,
  width: number,
): Array<string> {
  return diffLayout(theme, lines, width).map(({ row }) => row);
}
