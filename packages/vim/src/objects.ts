import {
  classOf,
  lineEnd,
  lineStart,
  nextGrapheme,
  previousGrapheme,
} from './text.ts';

export interface Span {
  start: number;
  end: number;
}

const PARENTHESES = ['(', ')'] as const;
const BRACES = ['{', '}'] as const;
const BRACKETS = ['[', ']'] as const;
const ANGLES = ['<', '>'] as const;
const BRACKET_OBJECTS = new Map<string, readonly [string, string]>([
  ['(', PARENTHESES],
  [')', PARENTHESES],
  ['b', PARENTHESES],
  ['{', BRACES],
  ['}', BRACES],
  ['B', BRACES],
  ['[', BRACKETS],
  [']', BRACKETS],
  ['<', ANGLES],
  ['>', ANGLES],
]);
const QUOTES = new Set(['"', "'", '`']);
const SPACING = /[ \t]/u;

function wordObject(
  text: string,
  cursor: number,
  bigWord: boolean,
  inner: boolean,
): Span | undefined {
  const start = lineStart(text, cursor);
  const end = lineEnd(text, cursor);
  if (start === end || cursor >= end) {
    return undefined;
  }
  const kindAt = (index: number) => classOf(text, index, bigWord);
  const runStart = (from: number) => {
    let index = from;
    while (index > start) {
      const previous = previousGrapheme(text, index);
      if (kindAt(previous) !== kindAt(from)) {
        break;
      }
      index = previous;
    }
    return index;
  };
  const runEnd = (from: number) => {
    let index = nextGrapheme(text, from);
    while (index < end && kindAt(index) === kindAt(from)) {
      index = nextGrapheme(text, index);
    }
    return index;
  };
  const first = runStart(cursor);
  const firstEnd = runEnd(cursor);
  if (inner) {
    return { start: first, end: firstEnd };
  }
  if (kindAt(cursor) === 'blank') {
    return { start: first, end: firstEnd >= end ? firstEnd : runEnd(firstEnd) };
  }
  if (firstEnd < end && kindAt(firstEnd) === 'blank') {
    return { start: first, end: runEnd(firstEnd) };
  }
  if (first > start) {
    const previous = previousGrapheme(text, first);
    if (kindAt(previous) === 'blank') {
      return { start: runStart(previous), end: firstEnd };
    }
  }
  return { start: first, end: firstEnd };
}

function quoteObject(
  text: string,
  cursor: number,
  quote: string,
  inner: boolean,
): Span | undefined {
  const start = lineStart(text, cursor);
  const end = lineEnd(text, cursor);
  const quotes: Array<number> = [];
  for (let index = start; index < end; index += 1) {
    if (text[index] === '\\') {
      index += 1;
    } else if (text[index] === quote) {
      quotes.push(index);
    }
  }
  for (let pair = 0; pair + 1 < quotes.length; pair += 2) {
    const open = quotes[pair];
    const close = quotes[pair + 1];
    if (open === undefined || close === undefined || cursor > close) {
      continue;
    }
    if (inner) {
      return { start: open + 1, end: close };
    }
    let after = close + 1;
    while (after < end && SPACING.test(text.charAt(after))) {
      after += 1;
    }
    if (after > close + 1) {
      return { start: open, end: after };
    }
    let before = open;
    while (before > start && SPACING.test(text.charAt(before - 1))) {
      before -= 1;
    }
    return { start: before, end: close + 1 };
  }
  return undefined;
}

function bracketObject(
  text: string,
  cursor: number,
  [open, close]: readonly [string, string],
  inner: boolean,
): Span | undefined {
  let depth = 0;
  let opening = -1;
  for (let index = cursor; index >= 0; index -= 1) {
    const character = text[index];
    if (character === close && index !== cursor) {
      depth += 1;
    } else if (character === open) {
      if (depth === 0) {
        opening = index;
        break;
      }
      depth -= 1;
    }
  }
  if (opening === -1) {
    return undefined;
  }
  depth = 0;
  for (let index = opening; index < text.length; index += 1) {
    const character = text[index];
    if (character === open) {
      depth += 1;
    } else if (character === close) {
      depth -= 1;
      if (depth === 0) {
        return inner
          ? { start: opening + 1, end: index }
          : { start: opening, end: index + 1 };
      }
    }
  }
  return undefined;
}

export function selectObject(
  text: string,
  cursor: number,
  kind: string,
  inner: boolean,
): Span | undefined {
  if (kind === 'w' || kind === 'W') {
    return wordObject(text, cursor, kind === 'W', inner);
  }
  if (QUOTES.has(kind)) {
    return quoteObject(text, cursor, kind, inner);
  }
  const pair = BRACKET_OBJECTS.get(kind);
  return pair === undefined
    ? undefined
    : bracketObject(text, cursor, pair, inner);
}
