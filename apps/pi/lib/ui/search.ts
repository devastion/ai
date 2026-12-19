import type { Theme } from '@earendil-works/pi-coding-agent';
import { sliceByColumn, visibleWidth } from '@earendil-works/pi-tui';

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

export function findMatches(
  lines: ReadonlyArray<string>,
  query: string,
): Array<Match> {
  const needle = query.toLowerCase();
  if (!needle) {
    return [];
  }
  const found: Array<Match> = [];
  for (const [line, text] of lines.entries()) {
    const haystack = text.toLowerCase();
    let at = haystack.indexOf(needle);
    while (at >= 0) {
      found.push({ line, start: at, end: at + needle.length });
      at = haystack.indexOf(needle, at + needle.length);
    }
  }
  return found;
}

// Styles are applied side by side, never nested, so a match never ends the row's own colours.
export function markRow(
  theme: Theme,
  body: string,
  plain: string,
  from: number,
  marks: ReadonlyArray<Mark> | undefined,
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
    out += sliceByColumn(body, at, left - at);
    out += mark.current
      ? theme.style(plain.slice(a, b), {
          fg: 'accent',
          bold: true,
          underline: true,
        })
      : theme.underline(sliceByColumn(body, left, right - left));
    at = right;
  }
  return at ? out + sliceByColumn(body, at, cells - at) : body;
}
