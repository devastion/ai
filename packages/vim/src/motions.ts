import {
  classOf,
  firstNonBlank,
  isEmptyLine,
  lastGraphemeStart,
  lineEnd,
  lineStart,
  lineStartOfNumber,
  nextGrapheme,
  offsetAtColumn,
  previousGrapheme,
} from './text.ts';

export interface Motion {
  target: number;
  linewise?: boolean;
  inclusive?: boolean;
}

export interface Find {
  character: string;
  forward: boolean;
  till: boolean;
}

export interface MotionInput {
  text: string;
  cursor: number;
  count: number | undefined;
  wantedColumn: number;
}

const OPENING = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
]);
const CLOSING = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);

function repeatStep(
  count: number,
  start: number,
  step: (index: number) => number,
): number {
  let index = start;
  for (let done = 0; done < count; done += 1) {
    const next = step(index);
    if (next === index) {
      break;
    }
    index = next;
  }
  return index;
}

function isBlankAt(text: string, index: number, bigWord: boolean): boolean {
  return text[index] === '\n' || classOf(text, index, bigWord) === 'blank';
}

function wordForwardOnce(text: string, from: number, bigWord: boolean): number {
  let index = from;
  if (index >= text.length) {
    return text.length;
  }
  if (text[index] === '\n') {
    index += 1;
  } else {
    const current = classOf(text, index, bigWord);
    if (current !== 'blank') {
      while (
        index < text.length &&
        text[index] !== '\n' &&
        classOf(text, index, bigWord) === current
      ) {
        index = nextGrapheme(text, index);
      }
    }
  }
  while (index < text.length) {
    if (text[index] === '\n') {
      if (lineStart(text, index) === index) {
        return index;
      }
      index += 1;
    } else if (classOf(text, index, bigWord) === 'blank') {
      index = nextGrapheme(text, index);
    } else {
      return index;
    }
  }
  return text.length;
}

function runEndFrom(text: string, from: number, bigWord: boolean): number {
  const current = classOf(text, from, bigWord);
  let index = from;
  for (;;) {
    const next = nextGrapheme(text, index);
    if (
      next >= text.length ||
      text[next] === '\n' ||
      classOf(text, next, bigWord) !== current
    ) {
      return index;
    }
    index = next;
  }
}

function wordEndOnce(text: string, from: number, bigWord: boolean): number {
  let index = nextGrapheme(text, from);
  while (index < text.length && isBlankAt(text, index, bigWord)) {
    index = nextGrapheme(text, index);
  }
  return index >= text.length ? from : runEndFrom(text, index, bigWord);
}

function wordBackwardOnce(
  text: string,
  from: number,
  bigWord: boolean,
): number {
  if (from <= 0) {
    return 0;
  }
  let index = previousGrapheme(text, from);
  while (index > 0 && isBlankAt(text, index, bigWord)) {
    if (text[index] === '\n' && lineStart(text, index) === index) {
      return index;
    }
    index = previousGrapheme(text, index);
  }
  const current = classOf(text, index, bigWord);
  while (index > 0) {
    const previous = previousGrapheme(text, index);
    if (
      text[previous] === '\n' ||
      classOf(text, previous, bigWord) !== current
    ) {
      break;
    }
    index = previous;
  }
  return index;
}

export function wordForward(
  text: string,
  from: number,
  count: number,
  bigWord: boolean,
): number {
  return repeatStep(count, from, (index) =>
    wordForwardOnce(text, index, bigWord),
  );
}

export function wordEnd(
  text: string,
  from: number,
  count: number,
  bigWord: boolean,
): number {
  return repeatStep(count, from, (index) => wordEndOnce(text, index, bigWord));
}

export function wordBackward(
  text: string,
  from: number,
  count: number,
  bigWord: boolean,
): number {
  return repeatStep(count, from, (index) =>
    wordBackwardOnce(text, index, bigWord),
  );
}

export function changeWordEnd(
  text: string,
  from: number,
  count: number,
  bigWord: boolean,
): number {
  const first = runEndFrom(text, from, bigWord);
  return wordEnd(text, first, count - 1, bigWord);
}

function lineDown(
  text: string,
  from: number,
  count: number,
): number | undefined {
  let start = lineStart(text, from);
  let moved = 0;
  while (moved < count) {
    const end = lineEnd(text, start);
    if (end >= text.length) {
      break;
    }
    start = end + 1;
    moved += 1;
  }
  return moved === 0 ? undefined : start;
}

function lineUp(text: string, from: number, count: number): number | undefined {
  let start = lineStart(text, from);
  let moved = 0;
  while (moved < count && start > 0) {
    start = lineStart(text, start - 1);
    moved += 1;
  }
  return moved === 0 ? undefined : start;
}

function verticalMotion(
  start: number | undefined,
  input: MotionInput,
): Motion | undefined {
  if (start === undefined) {
    return undefined;
  }
  return {
    target: offsetAtColumn(input.text, start, input.wantedColumn),
    linewise: true,
  };
}

function paragraphForward(text: string, from: number, count: number): number {
  let start = lineStart(text, from);
  for (let done = 0; done < count; done += 1) {
    while (isEmptyLine(text, start) && lineEnd(text, start) < text.length) {
      start = lineEnd(text, start) + 1;
    }
    while (!isEmptyLine(text, start)) {
      const end = lineEnd(text, start);
      if (end >= text.length) {
        return text.length;
      }
      start = end + 1;
    }
  }
  return start;
}

function paragraphBackward(text: string, from: number, count: number): number {
  let start = lineStart(text, from);
  for (let done = 0; done < count; done += 1) {
    while (start > 0 && isEmptyLine(text, start)) {
      start = lineStart(text, start - 1);
    }
    while (start > 0 && !isEmptyLine(text, start)) {
      start = lineStart(text, start - 1);
    }
  }
  return start;
}

function matchingBracket(text: string, cursor: number): Motion | undefined {
  const end = lineEnd(text, cursor);
  let at = cursor;
  while (
    at < end &&
    !(OPENING.has(text.charAt(at)) || CLOSING.has(text.charAt(at)))
  ) {
    at += 1;
  }
  if (at >= end) {
    return undefined;
  }
  const bracket = text.charAt(at);
  const forward = OPENING.has(bracket);
  const partner = forward ? OPENING.get(bracket) : CLOSING.get(bracket);
  const step = forward ? 1 : -1;
  let depth = 0;
  for (let index = at; index >= 0 && index < text.length; index += step) {
    const character = text.charAt(index);
    if (character === bracket) {
      depth += 1;
    } else if (character === partner) {
      depth -= 1;
      if (depth === 0) {
        return { target: index, inclusive: true };
      }
    }
  }
  return undefined;
}

export function findCharacter(
  text: string,
  cursor: number,
  find: Find,
  count: number,
  repeated: boolean,
): Motion | undefined {
  const start = lineStart(text, cursor);
  const end = lineEnd(text, cursor);
  let searchFrom = cursor;
  if (repeated && find.till) {
    searchFrom = find.forward
      ? nextGrapheme(text, cursor)
      : previousGrapheme(text, Math.max(cursor, start));
  }
  let found = -1;
  for (let done = 0; done < count; done += 1) {
    if (find.forward) {
      found = text.indexOf(find.character, nextGrapheme(text, searchFrom));
      if (found === -1 || found >= end) {
        return undefined;
      }
    } else {
      if (searchFrom <= start) {
        return undefined;
      }
      found = text.lastIndexOf(
        find.character,
        previousGrapheme(text, searchFrom),
      );
      if (found < start) {
        return undefined;
      }
    }
    searchFrom = found;
  }
  if (!find.till) {
    return { target: found, inclusive: find.forward };
  }
  return find.forward
    ? { target: previousGrapheme(text, found), inclusive: true }
    : { target: nextGrapheme(text, found) };
}

export function reverseFind(find: Find): Find {
  return { ...find, forward: !find.forward };
}

export function motionFor(key: string, input: MotionInput): Motion | undefined {
  const { text, cursor } = input;
  const count = input.count ?? 1;
  switch (key) {
    case 'h':
      return {
        target: repeatStep(count, cursor, (index) =>
          index > lineStart(text, index)
            ? previousGrapheme(text, index)
            : index,
        ),
      };
    case 'l':
      return {
        target: repeatStep(count, cursor, (index) =>
          index < lineEnd(text, index) ? nextGrapheme(text, index) : index,
        ),
      };
    case 'j':
      return verticalMotion(lineDown(text, cursor, count), input);
    case 'k':
      return verticalMotion(lineUp(text, cursor, count), input);
    case 'w':
    case 'W':
      return { target: wordForward(text, cursor, count, key === 'W') };
    case 'b':
    case 'B':
      return { target: wordBackward(text, cursor, count, key === 'B') };
    case 'e':
    case 'E':
      return {
        target: wordEnd(text, cursor, count, key === 'E'),
        inclusive: true,
      };
    case '0':
      return { target: lineStart(text, cursor) };
    case '^':
      return { target: firstNonBlank(text, cursor) };
    case '$': {
      const start =
        lineDown(text, cursor, count - 1) ?? lineStart(text, cursor);
      return { target: lastGraphemeStart(text, start), inclusive: true };
    }
    case 'gg':
      return {
        target: firstNonBlank(text, lineStartOfNumber(text, input.count ?? 1)),
        linewise: true,
      };
    case 'G':
      return {
        target: firstNonBlank(
          text,
          input.count === undefined
            ? lineStart(text, text.length)
            : lineStartOfNumber(text, input.count),
        ),
        linewise: true,
      };
    case '}':
      return { target: paragraphForward(text, cursor, count) };
    case '{':
      return { target: paragraphBackward(text, cursor, count) };
    case '%':
      return matchingBracket(text, cursor);
    default:
      return undefined;
  }
}
