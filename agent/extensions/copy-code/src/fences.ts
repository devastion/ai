/**
 * Fenced code block scanner, following CommonMark as `marked` implements it (pi renders with it).
 *
 * Limits: a fence needs at most 3 spaces of indent after one optional leading `>` quote marker, so
 * fences nested deeper than that (list items indented 4+ spaces, quotes in quotes) are not found.
 * 4-space indented code is not a block. A tab in the leading whitespace counts as 3 spaces.
 */

export type Fence = {
  /** First word of the info string, lowercased; empty when there is none. */
  readonly lang: string;
  /** Content lines without the fence lines and without a trailing newline. */
  readonly code: string;
  /** 0-based line index of the opening fence. */
  readonly line: number;
  /** Spaces before the opening fence, after the quote marker. */
  readonly indent: number;
};

type Opener = {
  readonly char: string;
  readonly size: number;
  readonly lang: string;
  readonly indent: number;
};

const TAB_WIDTH = 3;
const OPENER = /^(?<indent> {0,3})(?<fence>`{3,}|~{3,})(?<info>.*)$/v;
const CLOSER = /^ {0,3}(?<fence>`{3,}|~{3,})[ \t]*$/v;
const QUOTE = /^ {0,3}> ?/v;
const LEADING_WHITESPACE = /^[ \t]+/v;

/** Removes one quote marker and expands leading tabs. */
function prepare(line: string): string {
  return line
    .replace(QUOTE, '')
    .replace(LEADING_WHITESPACE, (ws) => ws.replaceAll('\t', ' '.repeat(TAB_WIDTH)));
}

function parseOpener(line: string): Opener | undefined {
  const groups = OPENER.exec(line)?.groups;
  if (groups === undefined) {
    return undefined;
  }
  const { fence = '', info = '', indent = '' } = groups;
  const char = fence.charAt(0);
  if (char === '`' && info.includes('`')) {
    return undefined;
  }
  const [lang = ''] = info.trim().split(/\s+/v);
  return { char, size: fence.length, lang: lang.toLowerCase(), indent: indent.length };
}

function closes(line: string, opener: Opener): boolean {
  const { fence } = CLOSER.exec(line)?.groups ?? {};
  return fence !== undefined && fence.startsWith(opener.char) && fence.length >= opener.size;
}

/** Index of the closing fence line, or `lines.length` when the fence is unclosed. */
function findCloser(lines: readonly string[], from: number, opener: Opener): number {
  let index = from;
  while (index < lines.length && !closes(lines[index] ?? '', opener)) {
    index += 1;
  }
  return index;
}

function stripIndent(line: string, indent: number): string {
  const spaces = Math.min(indent, line.length - line.trimStart().length);
  return line.slice(spaces);
}

export function scanFences(markdown: string): Fence[] {
  const lines = markdown
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => prepare(line));
  const fences: Fence[] = [];
  let index = 0;
  while (index < lines.length) {
    const opener = parseOpener(lines[index] ?? '');
    if (opener === undefined) {
      index += 1;
    } else {
      const end = findCloser(lines, index + 1, opener);
      const code = lines
        .slice(index + 1, end)
        .map((line) => stripIndent(line, opener.indent))
        .join('\n');
      fences.push({ lang: opener.lang, code, line: index, indent: opener.indent });
      index = end + 1;
    }
  }
  return fences;
}

/** Everything before the fence characters: indent and quote marker. */
function linePrefix(line: string): string {
  const at = line.search(/[`~]/v);
  return at === -1 ? '' : line.slice(0, at);
}

/**
 * Puts `label(N)` on its own line above each opening fence, numbering from `firstNumber`. Fences
 * come from `scanned` (default `markdown`; pass the ANSI-stripped text when the two differ only in
 * escape codes). Line endings of `markdown` are kept.
 */
export function labelFences(
  markdown: string,
  firstNumber: number,
  label: (number: number) => string,
  scanned: string = markdown,
): string {
  const fences = scanFences(scanned);
  const lines = markdown.split('\n');
  const sourceLines = scanned.split('\n');
  const target = lines.length === sourceLines.length ? lines : sourceLines;
  const above = new Map<number, string>();
  for (const [offset, fence] of fences.entries()) {
    const line = target[fence.line] ?? '';
    const eol = line.endsWith('\r') ? '\r' : '';
    above.set(fence.line, `${linePrefix(line)}${label(firstNumber + offset)}${eol}`);
  }
  return target
    .flatMap((line, at) => {
      const extra = above.get(at);
      if (extra === undefined) {
        return [line];
      }
      // A label glued to the previous paragraph line would join that paragraph in Markdown.
      const previous = target[at - 1];
      return previous !== undefined && previous.trim() !== '' ? ['', extra, line] : [extra, line];
    })
    .join('\n');
}
