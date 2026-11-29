/* oxlint-disable max-statements, complexity, max-lines, max-lines-per-function, max-params, no-magic-numbers -- Vim motions and text objects are branch-heavy offset arithmetic; splitting them would scatter one algorithm */
// Pure Vim logic. Works on `lines` and a cursor, with no TUI dependency.

export type Pos = {
  readonly line: number;
  readonly col: number;
};

export type Doc = {
  readonly lines: readonly string[];
  readonly cursor: Pos;
};

export type Register = {
  readonly text: string;
  readonly linewise: boolean;
};

export type Motion = {
  readonly to: Pos;
  readonly kind: 'exclusive' | 'inclusive' | 'linewise';
};

export type Range =
  | { readonly kind: 'char'; readonly start: number; readonly end: number }
  | { readonly kind: 'line'; readonly from: number; readonly to: number };

export type EditResult = {
  readonly lines: readonly string[];
  readonly cursor: Pos;
  readonly register?: Register | undefined;
  readonly insert?: boolean;
};

export type Operator = 'd' | 'c' | 'y';

function flat(lines: readonly string[]): string {
  return lines.join('\n');
}

export function offsetOf(lines: readonly string[], pos: Pos): number {
  let off = 0;
  for (let i = 0; i < pos.line; i++) {
    off += (lines[i]?.length ?? 0) + 1;
  }
  return off + pos.col;
}

export function posOf(lines: readonly string[], offset: number): Pos {
  let rest = Math.max(0, offset);
  for (let i = 0; i < lines.length; i++) {
    const len = lines[i]?.length ?? 0;
    if (rest <= len) {
      return { line: i, col: rest };
    }
    rest -= len + 1;
  }
  const last = Math.max(0, lines.length - 1);
  return { line: last, col: lines[last]?.length ?? 0 };
}

export function firstNonBlank(line: string): number {
  const idx = line.search(/\S/u);
  return idx === -1 ? Math.max(0, line.length - 1) : idx;
}

/** Keep the Normal-mode cursor on a character. */
export function clampNormal(lines: readonly string[], pos: Pos): Pos {
  const line = Math.min(Math.max(pos.line, 0), Math.max(0, lines.length - 1));
  const len = lines[line]?.length ?? 0;
  return { line, col: Math.min(Math.max(pos.col, 0), Math.max(0, len - 1)) };
}

// 0 = blank, 1 = keyword, 2 = punctuation
function charClass(ch: string | undefined): number {
  if (ch === undefined || /\s/u.test(ch)) {
    return 0;
  }
  return /\w/u.test(ch) ? 1 : 2;
}

function isEmptyLineBreak(s: string, i: number): boolean {
  return s[i] === '\n' && (i === 0 || s[i - 1] === '\n');
}

function nextWord(s: string, from: number): number {
  const n = s.length;
  let i = from;
  if (i >= n) {
    return n;
  }
  const c = charClass(s[i]);
  if (c !== 0) {
    while (i < n && charClass(s[i]) === c) {
      i++;
    }
  }
  while (i < n && charClass(s[i]) === 0 && !(i > from && isEmptyLineBreak(s, i))) {
    i++;
  }
  return i;
}

function prevWord(s: string, from: number): number {
  let i = Math.max(0, from - 1);
  while (i > 0 && charClass(s[i]) === 0 && !isEmptyLineBreak(s, i)) {
    i--;
  }
  const c = charClass(s[i]);
  if (c !== 0) {
    while (i > 0 && charClass(s[i - 1]) === c) {
      i--;
    }
  }
  return i;
}

function endWord(s: string, from: number): number {
  const n = s.length;
  let i = from + 1;
  while (i < n && charClass(s[i]) === 0) {
    i++;
  }
  if (i >= n) {
    return Math.max(0, n - 1);
  }
  const c = charClass(s[i]);
  while (i + 1 < n && charClass(s[i + 1]) === c) {
    i++;
  }
  return i;
}

export function motion(
  key: string,
  doc: Doc,
  count: number | undefined,
  forOperator: boolean,
  changeWord = false,
): Motion | undefined {
  const { lines, cursor } = doc;
  const n = count ?? 1;
  const lineText = lines[cursor.line] ?? '';
  const lastLine = lines.length - 1;
  switch (key) {
    case 'h': {
      return { to: { line: cursor.line, col: Math.max(0, cursor.col - n) }, kind: 'exclusive' };
    }
    case 'l': {
      const max = forOperator ? lineText.length : Math.max(0, lineText.length - 1);
      return { to: { line: cursor.line, col: Math.min(cursor.col + n, max) }, kind: 'exclusive' };
    }
    case 'j':
    case 'k': {
      const line = Math.min(Math.max(cursor.line + (key === 'j' ? n : -n), 0), lastLine);
      if (line === cursor.line) {
        return undefined;
      }
      return { to: { line, col: cursor.col }, kind: 'linewise' };
    }
    case '0': {
      return { to: { line: cursor.line, col: 0 }, kind: 'exclusive' };
    }
    case '^': {
      return { to: { line: cursor.line, col: firstNonBlank(lineText) }, kind: 'exclusive' };
    }
    case '$': {
      const line = Math.min(cursor.line + n - 1, lastLine);
      return { to: { line, col: lines[line]?.length ?? 0 }, kind: 'exclusive' };
    }
    case 'gg':
    case 'G': {
      const unset = key === 'gg' ? 0 : lastLine;
      const line = count === undefined ? unset : Math.min(Math.max(count - 1, 0), lastLine);
      return { to: { line, col: firstNonBlank(lines[line] ?? '') }, kind: 'linewise' };
    }
    case 'w':
    case 'b':
    case 'e': {
      const s = flat(lines);
      let off = offsetOf(lines, cursor);
      for (let k = 0; k < n; k++) {
        if (key === 'b') {
          off = prevWord(s, off);
        } else if (key === 'e') {
          off = endWord(s, changeWord && k === 0 ? off - 1 : off);
        } else {
          const target = nextWord(s, off);
          const here = posOf(lines, off);
          const there = posOf(lines, target);
          // `dw` on the last word of a line must not join the next line.
          off =
            forOperator && k === n - 1 && there.line > here.line
              ? offsetOf(lines, { line: here.line, col: lines[here.line]?.length ?? 0 })
              : target;
        }
      }
      return { to: posOf(lines, off), kind: key === 'e' ? 'inclusive' : 'exclusive' };
    }
    default: {
      return undefined;
    }
  }
}

export function rangeFromMotion(doc: Doc, m: Motion): Range {
  const { lines, cursor } = doc;
  if (m.kind === 'linewise') {
    return {
      kind: 'line',
      from: Math.min(cursor.line, m.to.line),
      to: Math.max(cursor.line, m.to.line),
    };
  }
  const a = offsetOf(lines, cursor);
  const b = offsetOf(lines, m.to);
  const start = Math.min(a, b);
  let end = Math.max(a, b);
  if (m.kind === 'inclusive') {
    end = Math.min(end + 1, flat(lines).length);
  } else {
    // An exclusive motion that ends in column 0 stops at the end of the previous line.
    const endPos = posOf(lines, end);
    if (endPos.col === 0 && endPos.line > posOf(lines, start).line) {
      end -= 1;
    }
  }
  return { kind: 'char', start, end };
}

// --- text objects -------------------------------------------------------

const PAIRS: Readonly<Record<string, readonly [string, string]>> = {
  '(': ['(', ')'],
  ')': ['(', ')'],
  b: ['(', ')'],
  '[': ['[', ']'],
  ']': ['[', ']'],
  '{': ['{', '}'],
  '}': ['{', '}'],
  B: ['{', '}'],
  '<': ['<', '>'],
  '>': ['<', '>'],
};

export function textObject(kind: 'i' | 'a', ch: string, doc: Doc): Range | undefined {
  const { lines, cursor } = doc;
  const line = lines[cursor.line] ?? '';
  const base = offsetOf(lines, { line: cursor.line, col: 0 });
  function inLine(a: number, b: number): Range {
    return { kind: 'char', start: base + a, end: base + b };
  }

  if (ch === 'w') {
    if (line.length === 0) {
      return undefined;
    }
    const col = Math.min(cursor.col, line.length - 1);
    const c = charClass(line[col]);
    let a = col;
    let b = col + 1;
    while (a > 0 && charClass(line[a - 1]) === c) {
      a--;
    }
    while (b < line.length && charClass(line[b]) === c) {
      b++;
    }
    if (kind === 'i') {
      return inLine(a, b);
    }
    if (c === 0) {
      const w = charClass(line[b]);
      if (w !== 0) {
        while (b < line.length && charClass(line[b]) === w) {
          b++;
        }
      }
      return inLine(a, b);
    }
    // At the end of the line there are no trailing blanks, so `aw` takes the leading ones.
    if (b < line.length && charClass(line[b]) === 0) {
      while (b < line.length && charClass(line[b]) === 0) {
        b++;
      }
    } else {
      while (a > 0 && charClass(line[a - 1]) === 0) {
        a--;
      }
    }
    return inLine(a, b);
  }

  if (ch === '"' || ch === "'" || ch === '`') {
    const quotes: number[] = [];
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '\\') {
        i++;
      } else if (line[i] === ch) {
        quotes.push(i);
      }
    }
    let pair: [number, number] | undefined;
    for (let i = 0; i + 1 < quotes.length; i += 2) {
      const open = quotes[i];
      const close = quotes[i + 1];
      if (open === undefined || close === undefined) {
        break;
      }
      if (cursor.col <= close) {
        pair = [open, close];
        break;
      }
    }
    if (!pair) {
      return undefined;
    }
    if (kind === 'i') {
      return inLine(pair[0] + 1, pair[1]);
    }
    let [a, b] = [pair[0], pair[1] + 1];
    if (charClass(line[b]) === 0 && b < line.length) {
      while (b < line.length && charClass(line[b]) === 0) {
        b++;
      }
    } else {
      while (a > 0 && charClass(line[a - 1]) === 0) {
        a--;
      }
    }
    return inLine(a, b);
  }

  const pair = PAIRS[ch];
  if (!pair) {
    return undefined;
  }
  const [open, close] = pair;
  const s = flat(lines);
  const off = offsetOf(lines, cursor);
  let start = -1;
  if (s[off] === open) {
    start = off;
  } else {
    let depth = 0;
    for (let i = s[off] === close ? off - 1 : off; i >= 0; i--) {
      if (s[i] === close) {
        depth++;
      } else if (s[i] === open) {
        if (depth === 0) {
          start = i;
          break;
        }
        depth--;
      }
    }
  }
  if (start === -1) {
    return undefined;
  }
  let end = -1;
  let depth = 0;
  for (let j = start + 1; j < s.length; j++) {
    if (s[j] === open) {
      depth++;
    } else if (s[j] === close) {
      if (depth === 0) {
        end = j;
        break;
      }
      depth--;
    }
  }
  if (end === -1) {
    return undefined;
  }
  if (kind === 'a') {
    return { kind: 'char', start, end: end + 1 };
  }
  // `{` and `}` on their own lines: the inner text is the whole lines between them.
  const closeLine = s.lastIndexOf('\n', end - 1) + 1;
  if (s[start + 1] === '\n' && closeLine > start && /^\s*$/u.test(s.slice(closeLine, end))) {
    const from = start + 2;
    return { kind: 'char', start: from, end: Math.max(from, closeLine) };
  }
  return { kind: 'char', start: start + 1, end };
}

// --- operators ----------------------------------------------------------

export function applyOperator(op: Operator, doc: Doc, range: Range): EditResult {
  const { lines, cursor } = doc;
  if (range.kind === 'line') {
    const yanked: Register = {
      text: lines.slice(range.from, range.to + 1).join('\n'),
      linewise: true,
    };
    if (op === 'y') {
      return {
        lines,
        cursor: {
          line: range.from,
          col: Math.min(cursor.col, Math.max(0, (lines[range.from]?.length ?? 0) - 1)),
        },
        register: yanked,
      };
    }
    // `cc` keeps the indent of the first changed line.
    const indent = /^\s*/u.exec(lines[range.from] ?? '')?.[0] ?? '';
    const rest = [
      ...lines.slice(0, range.from),
      ...(op === 'c' ? [indent] : []),
      ...lines.slice(range.to + 1),
    ];
    const next = rest.length === 0 ? [''] : rest;
    const line = Math.min(range.from, next.length - 1);
    return {
      lines: next,
      cursor: { line, col: op === 'c' ? indent.length : firstNonBlank(next[line] ?? '') },
      register: yanked,
      insert: op === 'c',
    };
  }

  const s = flat(lines);
  const text = s.slice(range.start, range.end);
  const register: Register | undefined = text ? { text, linewise: false } : undefined;
  if (op === 'y') {
    return { lines, cursor: posOf(lines, range.start), register };
  }
  const next = (s.slice(0, range.start) + s.slice(range.end)).split('\n');
  const at = posOf(next, range.start);
  return {
    lines: next,
    cursor: op === 'c' ? at : clampNormal(next, at),
    register,
    insert: op === 'c',
  };
}

// --- paste --------------------------------------------------------------

export function paste(doc: Doc, reg: Register, before: boolean, count: number): EditResult {
  const { lines, cursor } = doc;
  if (reg.linewise) {
    const block = Array.from({ length: count }, () => reg.text.split('\n')).flat();
    const at = before ? cursor.line : cursor.line + 1;
    const next = [...lines.slice(0, at), ...block, ...lines.slice(at)];
    return { lines: next, cursor: { line: at, col: firstNonBlank(block[0] ?? '') } };
  }
  const s = flat(lines);
  const lineLen = lines[cursor.line]?.length ?? 0;
  const off = offsetOf(lines, cursor) + (before || lineLen === 0 ? 0 : 1);
  const text = reg.text.repeat(count);
  const next = (s.slice(0, off) + text + s.slice(off)).split('\n');
  const end = text.includes('\n') ? off : off + text.length - 1;
  return { lines: next, cursor: clampNormal(next, posOf(next, end)) };
}

// --- commands -----------------------------------------------------------

export type MotionKey = 'h' | 'l' | 'j' | 'k' | 'w' | 'b' | 'e' | '0' | '^' | '$' | 'gg' | 'G';

export type OperatorTarget =
  | { readonly type: 'motion'; readonly key: MotionKey }
  | { readonly type: 'textObject'; readonly scope: 'i' | 'a'; readonly object: string }
  | { readonly type: 'line' };

export type InsertAt = 'i' | 'a' | 'I' | 'A' | 'o' | 'O';

/** Normal-mode cursor after a motion, or `undefined` when the motion cannot move. */
export function moveCursor(doc: Doc, key: MotionKey, count: number | undefined): Pos | undefined {
  const m = motion(key, doc, count, false);
  return m ? clampNormal(doc.lines, m.to) : undefined;
}

/** Apply an operator to its target; `undefined` leaves the buffer unchanged. */
export function operate(
  op: Operator,
  target: OperatorTarget,
  doc: Doc,
  count?: number,
): EditResult | undefined {
  if (target.type === 'line') {
    const from = doc.cursor.line;
    const to = Math.min(from + (count ?? 1) - 1, doc.lines.length - 1);
    return applyOperator(op, doc, { kind: 'line', from, to });
  }
  if (target.type === 'textObject') {
    const range = textObject(target.scope, target.object, doc);
    return range ? applyOperator(op, doc, range) : undefined;
  }
  const changeWord =
    op === 'c' &&
    target.key === 'w' &&
    /\S/u.test(doc.lines[doc.cursor.line]?.[doc.cursor.col] ?? '');
  const m = motion(changeWord ? 'e' : target.key, doc, count, true, changeWord);
  return m ? applyOperator(op, doc, rangeFromMotion(doc, m)) : undefined;
}

/** Buffer and cursor for entering Insert mode with `i a I A o O`. */
export function insertAt(doc: Doc, at: InsertAt): EditResult {
  const { lines, cursor } = doc;
  const line = lines[cursor.line] ?? '';
  switch (at) {
    case 'i': {
      return { lines, cursor };
    }
    case 'a': {
      return {
        lines,
        cursor: {
          line: cursor.line,
          col: Math.min(cursor.col + (line.length > 0 ? 1 : 0), line.length),
        },
      };
    }
    case 'I': {
      return { lines, cursor: { line: cursor.line, col: line.search(/\S|$/u) } };
    }
    case 'A': {
      return { lines, cursor: { line: cursor.line, col: line.length } };
    }
    case 'o':
    case 'O': {
      const row = at === 'o' ? cursor.line + 1 : cursor.line;
      return {
        lines: [...lines.slice(0, row), '', ...lines.slice(row)],
        cursor: { line: row, col: 0 },
      };
    }
    default: {
      return { lines, cursor };
    }
  }
}
