const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WORD_CHARACTER = /[\p{L}\p{N}_]/u;
const BLANK_CHARACTER = /\s/u;
const INDENT_CHARACTER = /[ \t]/u;

export type CharacterClass = 'blank' | 'word' | 'punctuation';

export function lineStart(text: string, index: number): number {
  return index <= 0 ? 0 : text.lastIndexOf('\n', index - 1) + 1;
}

export function lineEnd(text: string, index: number): number {
  const found = text.indexOf('\n', index);
  return found === -1 ? text.length : found;
}

export function isEmptyLine(text: string, index: number): boolean {
  return lineStart(text, index) === lineEnd(text, index);
}

export function nextGrapheme(text: string, index: number): number {
  if (index >= text.length) {
    return text.length;
  }
  if (text[index] === '\n') {
    return index + 1;
  }
  const segments = graphemes.segment(text.slice(index, lineEnd(text, index)));
  const first = segments[Symbol.iterator]().next();
  return index + (first.done ? 1 : first.value.segment.length);
}

export function previousGrapheme(text: string, index: number): number {
  if (index <= 0) {
    return 0;
  }
  if (text[index - 1] === '\n') {
    return index - 1;
  }
  const start = lineStart(text, index);
  let previous = start;
  for (const { index: offset } of graphemes.segment(text.slice(start, index))) {
    previous = start + offset;
  }
  return previous;
}

export function lastGraphemeStart(text: string, index: number): number {
  const end = lineEnd(text, index);
  return end === lineStart(text, index) ? end : previousGrapheme(text, end);
}

export function clampToNormal(text: string, index: number): number {
  const bounded = Math.min(Math.max(index, 0), text.length);
  return bounded < lineEnd(text, bounded)
    ? bounded
    : lastGraphemeStart(text, bounded);
}

export function firstNonBlank(text: string, index: number): number {
  const start = lineStart(text, index);
  const end = lineEnd(text, index);
  let at = start;
  while (at < end && INDENT_CHARACTER.test(text.charAt(at))) {
    at += 1;
  }
  return at === end ? lastGraphemeStart(text, start) : at;
}

export function columnOf(text: string, index: number): number {
  return index - lineStart(text, index);
}

export function offsetAtColumn(
  text: string,
  start: number,
  column: number,
): number {
  const end = lineEnd(text, start);
  let offset = start;
  while (offset < end) {
    const next = nextGrapheme(text, offset);
    if (next > start + column) {
      return offset;
    }
    offset = next;
  }
  return end;
}

export function classOf(
  text: string,
  index: number,
  bigWord: boolean,
): CharacterClass {
  const point = text.codePointAt(index);
  if (point === undefined) {
    return 'blank';
  }
  const character = String.fromCodePoint(point);
  if (BLANK_CHARACTER.test(character)) {
    return 'blank';
  }
  if (bigWord || WORD_CHARACTER.test(character)) {
    return 'word';
  }
  return 'punctuation';
}

export function splice(
  text: string,
  start: number,
  end: number,
  replacement: string,
): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

export function lineStartOfNumber(text: string, lineNumber: number): number {
  let start = 0;
  for (let line = 1; line < lineNumber; line += 1) {
    const end = lineEnd(text, start);
    if (end >= text.length) {
      break;
    }
    start = end + 1;
  }
  return start;
}
