import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { sliceCells } from './layout.ts';

export interface Match {
  line: number;
  start: number;
  end: number;
}

export interface Mark {
  start: number;
  end: number;
  current: boolean;
}

export type Range = readonly [start: number, end: number];

// Offsets index the original text, so matches are found there; lowercasing first can change the length of some characters.
export function occurrences(text: string, needle: string): Array<Range> {
  if (!needle) {
    return [];
  }
  const pattern = new RegExp(
    needle.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`),
    'giu',
  );
  return [...text.matchAll(pattern)].map((found): Range => [
    found.index,
    found.index + found[0].length,
  ]);
}

export function findMatches(
  lines: ReadonlyArray<string>,
  query: string,
): Array<Match> {
  return lines.flatMap((text, line) =>
    occurrences(text, query).map(([start, end]) => ({ line, start, end })),
  );
}

// Each character of the chunk must appear in order; one missing character drops the whole chunk.
function inOrder(text: string, chunk: string): Array<Range> {
  const found: Array<Range> = [];
  let from = 0;
  for (const wanted of chunk) {
    let index = from;
    let hit: Range | undefined;
    for (const character of text.slice(from)) {
      const start = index;
      index += character.length;
      if (character.toLowerCase() === wanted.toLowerCase()) {
        hit = [start, index];
        break;
      }
    }
    if (!hit) {
      return [];
    }
    found.push(hit);
    from = hit[1];
  }
  return found;
}

// Fuzzy matching hides its positions, so highlights take each chunk's exact substring or its characters in order.
export function matchRanges(query: string, text: string): Array<Range> {
  const ranges: Array<Range> = [];
  for (const chunk of query
    .trim()
    .split(/[\s/]+/u)
    .filter(Boolean)) {
    const exact = occurrences(text, chunk)[0];
    ranges.push(...(exact ? [exact] : inOrder(text, chunk)));
  }
  const merged: Array<[start: number, end: number]> = [];
  for (const [start, end] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

// Styles are applied side by side, never nested, so a match never ends the row's own colours.
// A highlight function replaces the default look, for callers whose body is already painted.
export function markRow(
  theme: Theme,
  body: string,
  plain: string,
  from: number,
  marks: ReadonlyArray<Mark> | undefined,
  highlight?: (text: string) => string,
): string {
  if (!marks?.length) {
    return body;
  }
  const cells = visibleWidth(plain);
  let out = '';
  let at = 0;
  for (const mark of marks) {
    const a = Math.max(mark.start, from) - from;
    const b = Math.min(mark.end, from + plain.length) - from;
    if (b <= a) {
      continue;
    }
    const left = visibleWidth(plain.slice(0, a));
    const right = visibleWidth(plain.slice(0, b));
    if (left < at) {
      continue;
    }
    out += sliceCells(body, at, left - at);
    out += highlight
      ? highlight(plain.slice(a, b))
      : mark.current
        ? theme.style(plain.slice(a, b), {
            fg: 'accent',
            bold: true,
            underline: true,
          })
        : theme.underline(sliceCells(body, left, right - left));
    at = right;
  }
  return at ? out + sliceCells(body, at, cells - at) : body;
}
