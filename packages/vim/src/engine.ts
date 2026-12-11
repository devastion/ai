import {
  changeWordEnd,
  findCharacter,
  motionFor,
  reverseFind,
} from './motions.ts';
import type { Find, Motion } from './motions.ts';
import { selectObject } from './objects.ts';
import {
  classOf,
  clampToNormal,
  columnOf,
  firstNonBlank,
  lineEnd,
  lineStart,
  nextGrapheme,
  offsetAtColumn,
  previousGrapheme,
  splice,
} from './text.ts';
import type { Span } from './objects.ts';

export type Mode = 'insert' | 'normal' | 'visual' | 'visual-line';
export type Outcome = 'consumed' | 'passthrough';

export interface Buffer {
  text: string;
  cursor: number;
}

interface Register {
  text: string;
  linewise: boolean;
}

interface Range extends Span {
  linewise: boolean;
}

interface Change {
  keys: Array<string>;
  inserted?: string;
}

type Operator = 'd' | 'c' | 'y';
type Awaiting = 'g' | 'f' | 'F' | 't' | 'T' | 'r' | 'i' | 'a';
type ColumnPolicy = 'track' | 'keep' | 'end';

const MAX_COUNT = 9999;
const MODE_NAMES: Record<Mode, string> = {
  insert: 'INSERT',
  normal: 'NORMAL',
  visual: 'VISUAL',
  'visual-line': 'V-LINE',
};
const KEY_ALIASES = new Map([
  ['<Left>', 'h'],
  ['<Right>', 'l'],
  ['<Up>', 'k'],
  ['<Down>', 'j'],
  ['<BS>', 'h'],
]);
const SHORTHANDS = new Map<string, readonly [Operator, string]>([
  ['x', ['d', 'l']],
  ['X', ['d', 'h']],
  ['D', ['d', '$']],
  ['C', ['c', '$']],
  ['s', ['c', 'l']],
  ['S', ['c', 'c']],
  ['Y', ['y', 'y']],
]);
const OPERATORS = new Set(['d', 'c', 'y']);
const MOTION_KEYS = new Set('hjklwbeWBE0^$G{}%;,');
const FIND_KEYS = new Set(['f', 'F', 't', 'T']);
const LEADING_BLANKS = /^[ \t]+/u;
const TRAILING_BLANK = /\s$/u;

function isCharacterKey(key: string): boolean {
  return key.length > 0 && !(key.length > 1 && key.startsWith('<'));
}

function isOperator(key: string): key is Operator {
  return OPERATORS.has(key);
}

function isAwaitingKey(key: string): key is Awaiting {
  return key === 'g' || FIND_KEYS.has(key);
}

function toggleCase(text: string): string {
  return Array.from(text, (character) =>
    character === character.toUpperCase()
      ? character.toLowerCase()
      : character.toUpperCase(),
  ).join('');
}

function lineSpan(text: string, cursor: number, count: number): Range {
  const start = lineStart(text, cursor);
  let end = lineEnd(text, cursor);
  for (let line = 1; line < count && end < text.length; line += 1) {
    end = lineEnd(text, end + 1);
  }
  return { start, end, linewise: true };
}

function graphemesFrom(text: string, from: number, count: number): number {
  const end = lineEnd(text, from);
  let index = from;
  for (let done = 0; done < count && index < end; done += 1) {
    index = nextGrapheme(text, index);
  }
  return index;
}

function insertedBetween(before: string, after: string): string {
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return after.slice(prefix, after.length - suffix);
}

export class VimEngine {
  mode: Mode = 'insert';
  private register: Register | undefined;
  private undoStack: Array<Buffer> = [];
  private redoStack: Array<Buffer> = [];
  private countText = '';
  private operatorCountText = '';
  private operator: Operator | undefined;
  private awaiting: Awaiting | undefined;
  private wantedColumn = 0;
  private columnPolicy: ColumnPolicy = 'track';
  private lastFind: Find | undefined;
  private anchor = 0;
  private commandKeys: Array<string> = [];
  private lastChange: Change | undefined;
  private insertChange: Change | undefined;
  private insertStart: Buffer | undefined;
  private insertSnapshot: Buffer | undefined;
  private replaying = false;

  get label(): string {
    const pending = this.commandKeys.join('');
    return pending === ''
      ? MODE_NAMES[this.mode]
      : `${MODE_NAMES[this.mode]} ${pending}`;
  }

  get inserting(): boolean {
    return this.mode === 'insert';
  }

  get idle(): boolean {
    return (
      this.countText === '' &&
      this.operatorCountText === '' &&
      this.operator === undefined &&
      this.awaiting === undefined
    );
  }

  selection(text: string, cursor: number): Span | undefined {
    if (this.mode !== 'visual' && this.mode !== 'visual-line') {
      return undefined;
    }
    const { start, end } = this.selectionRange({ text, cursor }, false);
    return { start, end };
  }

  cancel(): void {
    this.countText = '';
    this.operatorCountText = '';
    this.operator = undefined;
    this.awaiting = undefined;
    this.commandKeys = [];
  }

  reset(): void {
    this.cancel();
    this.mode = 'insert';
    this.undoStack = [];
    this.redoStack = [];
    this.insertStart = undefined;
    this.insertSnapshot = undefined;
    this.insertChange = undefined;
  }

  record(snapshot: Buffer, buf: Buffer): void {
    if (buf.text !== snapshot.text) {
      this.undoStack.push({ ...snapshot });
      this.redoStack = [];
    }
  }

  beginTyping(buf: Buffer): void {
    this.insertSnapshot ??= { ...buf };
    this.insertStart ??= { ...buf };
  }

  leaveInsert(buf: Buffer): void {
    if (this.insertChange && this.insertStart) {
      this.insertChange.inserted = insertedBetween(
        this.insertStart.text,
        buf.text,
      );
    }
    if (this.insertSnapshot) {
      this.record(this.insertSnapshot, buf);
    }
    this.insertChange = undefined;
    this.insertSnapshot = undefined;
    this.insertStart = undefined;
    this.mode = 'normal';
    if (buf.cursor > lineStart(buf.text, buf.cursor)) {
      buf.cursor = previousGrapheme(buf.text, buf.cursor);
    }
    buf.cursor = clampToNormal(buf.text, buf.cursor);
    this.wantedColumn = columnOf(buf.text, buf.cursor);
  }

  handle(key: string, buf: Buffer): Outcome {
    if (this.mode === 'insert') {
      return 'passthrough';
    }
    buf.cursor = clampToNormal(buf.text, buf.cursor);
    if (key === '<Esc>' || key === '<CR>') {
      if (this.mode === 'normal' && this.idle) {
        return 'passthrough';
      }
      this.cancel();
      if (key === '<Esc>') {
        this.mode = 'normal';
      }
      return 'consumed';
    }
    this.commandKeys.push(key);
    this.columnPolicy = 'track';
    if (this.mode === 'normal') {
      this.normalKey(key, buf);
    } else {
      this.visualKey(key, buf);
    }
    if (!this.inserting) {
      buf.cursor = clampToNormal(buf.text, buf.cursor);
      if (this.idle) {
        this.updateWantedColumn(buf);
      }
    }
    return 'consumed';
  }

  private updateWantedColumn(buf: Buffer): void {
    if (this.columnPolicy === 'end') {
      this.wantedColumn = Infinity;
    } else if (this.columnPolicy === 'track') {
      this.wantedColumn = columnOf(buf.text, buf.cursor);
    }
  }

  private get count(): number | undefined {
    const first = this.countText === '' ? undefined : Number(this.countText);
    const second =
      this.operatorCountText === ''
        ? undefined
        : Number(this.operatorCountText);
    if (first === undefined && second === undefined) {
      return undefined;
    }
    return Math.min((first ?? 1) * (second ?? 1), MAX_COUNT);
  }

  private complete(record: boolean): void {
    if (record && !this.replaying) {
      this.lastChange = { keys: [...this.commandKeys] };
      if (this.mode === 'insert') {
        this.insertChange = this.lastChange;
      }
    }
    this.cancel();
  }

  private change(buf: Buffer, record: boolean, edit: () => void): void {
    const snapshot = { ...buf };
    edit();
    if (this.mode === 'insert') {
      this.insertSnapshot = snapshot;
    } else {
      this.record(snapshot, buf);
    }
    this.complete(record);
  }

  private beginInsert(buf: Buffer): void {
    this.mode = 'insert';
    this.insertStart = { ...buf };
  }

  private collectDigit(key: string): boolean {
    if (!/^[0-9]$/u.test(key)) {
      return false;
    }
    const collected = this.operator ? this.operatorCountText : this.countText;
    if (key === '0' && collected === '') {
      return false;
    }
    if (this.operator) {
      this.operatorCountText += key;
    } else {
      this.countText += key;
    }
    return true;
  }

  private normalKey(rawKey: string, buf: Buffer): void {
    const key = KEY_ALIASES.get(rawKey) ?? rawKey;
    if (this.awaiting) {
      this.awaitedKey(key, buf);
      return;
    }
    if (this.collectDigit(key)) {
      return;
    }
    if (this.operator) {
      this.operatorPendingKey(key, buf);
      return;
    }
    const shorthand = SHORTHANDS.get(key);
    if (shorthand) {
      this.operator = shorthand[0];
      this.normalKey(shorthand[1], buf);
      return;
    }
    if (isOperator(key)) {
      this.operator = key;
      return;
    }
    if (isAwaitingKey(key)) {
      this.awaiting = key;
      return;
    }
    if (MOTION_KEYS.has(key)) {
      this.applyMotion(this.resolveMotion(key, buf), buf, key);
      return;
    }
    this.command(key, buf);
  }

  private operatorPendingKey(key: string, buf: Buffer): void {
    const operator = this.operator;
    if (operator === undefined) {
      return;
    }
    if (key === operator) {
      this.operate(
        operator,
        lineSpan(buf.text, buf.cursor, this.count ?? 1),
        buf,
        true,
      );
    } else if (key === 'i' || key === 'a' || isAwaitingKey(key)) {
      this.awaiting = key;
    } else if (MOTION_KEYS.has(key)) {
      this.applyMotion(this.resolveMotion(key, buf), buf, key);
    } else {
      this.cancel();
    }
  }

  private resolveMotion(key: string, buf: Buffer): Motion | undefined {
    const { text, cursor } = buf;
    const count = this.count;
    if (key === ';' || key === ',') {
      const find = key === ';' ? this.lastFind : this.reversedFind();
      return find && findCharacter(text, cursor, find, count ?? 1, true);
    }
    const bigWord = key === 'W';
    if (
      this.operator === 'c' &&
      (key === 'w' || bigWord) &&
      classOf(text, cursor, bigWord) !== 'blank'
    ) {
      return {
        target: changeWordEnd(text, cursor, count ?? 1, bigWord),
        inclusive: true,
      };
    }
    return motionFor(key, {
      text,
      cursor,
      count,
      wantedColumn: this.wantedColumn,
    });
  }

  private reversedFind(): Find | undefined {
    return this.lastFind && reverseFind(this.lastFind);
  }

  private applyMotion(
    motion: Motion | undefined,
    buf: Buffer,
    key: string,
  ): void {
    if (!motion) {
      this.cancel();
      return;
    }
    if (this.operator) {
      this.operate(this.operator, this.rangeOf(motion, buf), buf, true);
      return;
    }
    buf.cursor = motion.target;
    if (key === 'j' || key === 'k') {
      this.columnPolicy = 'keep';
    } else if (key === '$') {
      this.columnPolicy = 'end';
    }
    this.complete(false);
  }

  private rangeOf(motion: Motion, buf: Buffer): Range {
    const { text, cursor } = buf;
    const from = Math.min(cursor, motion.target);
    const to = Math.max(cursor, motion.target);
    if (motion.linewise) {
      return {
        start: lineStart(text, from),
        end: lineEnd(text, to),
        linewise: true,
      };
    }
    if (motion.inclusive) {
      const end =
        to >= text.length || text[to] === '\n' ? to : nextGrapheme(text, to);
      return { start: from, end, linewise: false };
    }
    if (to > from && to === lineStart(text, to) && lineStart(text, from) < to) {
      const end = to - 1;
      if (from <= firstNonBlank(text, from)) {
        return { start: lineStart(text, from), end, linewise: true };
      }
      return { start: from, end, linewise: false };
    }
    return { start: from, end: to, linewise: false };
  }

  private operate(
    operator: Operator,
    range: Range,
    buf: Buffer,
    record: boolean,
  ): void {
    const { start, end, linewise } = range;
    if (operator === 'y') {
      this.register = { text: buf.text.slice(start, end), linewise };
      buf.cursor = linewise
        ? offsetAtColumn(buf.text, start, columnOf(buf.text, buf.cursor))
        : start;
      this.complete(false);
      return;
    }
    this.change(buf, record, () => {
      this.register = { text: buf.text.slice(start, end), linewise };
      if (operator === 'c') {
        buf.text = splice(buf.text, start, end, '');
        buf.cursor = start;
        this.beginInsert(buf);
      } else {
        this.deleteSpan(buf, range);
      }
    });
  }

  private deleteSpan(buf: Buffer, { start, end, linewise }: Range): void {
    if (!linewise) {
      buf.text = splice(buf.text, start, end, '');
      buf.cursor = start;
      return;
    }
    const lastLine = end >= buf.text.length;
    const cutStart = lastLine && start > 0 ? start - 1 : start;
    const cutEnd = lastLine ? end : end + 1;
    buf.text = splice(buf.text, cutStart, cutEnd, '');
    buf.cursor = firstNonBlank(buf.text, Math.min(cutStart, buf.text.length));
  }

  private awaitedKey(key: string, buf: Buffer): void {
    const awaiting = this.awaiting;
    this.awaiting = undefined;
    if (awaiting === 'g') {
      if (key === 'g') {
        this.applyMotion(this.resolveMotion('gg', buf), buf, 'gg');
      } else {
        this.cancel();
      }
      return;
    }
    if (awaiting === undefined || !isCharacterKey(key)) {
      this.cancel();
      return;
    }
    if (awaiting === 'r') {
      this.replace(key, buf);
    } else if (awaiting === 'i' || awaiting === 'a') {
      this.selectTextObject(key, awaiting === 'i', buf);
    } else {
      const find: Find = {
        character: key,
        forward: awaiting === 'f' || awaiting === 't',
        till: awaiting === 't' || awaiting === 'T',
      };
      this.lastFind = find;
      this.applyMotion(
        findCharacter(buf.text, buf.cursor, find, this.count ?? 1, false),
        buf,
        awaiting,
      );
    }
  }

  private selectTextObject(kind: string, inner: boolean, buf: Buffer): void {
    const span = selectObject(buf.text, buf.cursor, kind, inner);
    if (!span || span.end <= span.start) {
      this.cancel();
      return;
    }
    if (this.operator) {
      this.operate(this.operator, { ...span, linewise: false }, buf, true);
      return;
    }
    this.anchor = span.start;
    buf.cursor = previousGrapheme(buf.text, span.end);
    this.complete(false);
  }

  private replace(character: string, buf: Buffer): void {
    const visual = this.mode !== 'normal';
    const range = visual
      ? this.selectionRange(buf, false)
      : {
          start: buf.cursor,
          end: graphemesFrom(buf.text, buf.cursor, this.count ?? 1),
          linewise: false,
        };
    const wanted = visual ? 0 : (this.count ?? 1);
    let replacement = '';
    let replaced = 0;
    for (
      let at = range.start;
      at < range.end;
      at = nextGrapheme(buf.text, at)
    ) {
      replacement += buf.text[at] === '\n' ? '\n' : character;
      replaced += 1;
    }
    if (replaced === 0 || (!visual && replaced < wanted)) {
      this.cancel();
      return;
    }
    this.mode = 'normal';
    this.change(buf, !visual, () => {
      buf.text = splice(buf.text, range.start, range.end, replacement);
      buf.cursor = visual
        ? range.start
        : range.start + character.length * (replaced - 1);
    });
  }

  private command(key: string, buf: Buffer): void {
    const { text, cursor } = buf;
    const count = this.count ?? 1;
    switch (key) {
      case 'i':
        this.insertAt(buf, cursor);
        return;
      case 'a':
        this.insertAt(
          buf,
          cursor < lineEnd(text, cursor) ? nextGrapheme(text, cursor) : cursor,
        );
        return;
      case 'I':
        this.insertAt(buf, firstNonBlank(text, cursor));
        return;
      case 'A':
        this.insertAt(buf, lineEnd(text, cursor));
        return;
      case 'o':
      case 'O':
        this.openLine(buf, key === 'o');
        return;
      case 'p':
      case 'P':
        this.put(buf, key === 'p', count);
        return;
      case 'r':
        this.awaiting = 'r';
        return;
      case 'J':
        this.join(buf, count);
        return;
      case '~':
        this.toggleCharacters(buf, count);
        return;
      case 'u':
        this.undo(buf, count);
        return;
      case '<C-r>':
        this.redo(buf, count);
        return;
      case '.':
        this.repeatLastChange(buf);
        return;
      case 'v':
      case 'V':
        this.anchor = cursor;
        this.mode = key === 'v' ? 'visual' : 'visual-line';
        this.complete(false);
        return;
      default:
        this.cancel();
    }
  }

  private insertAt(buf: Buffer, at: number): void {
    this.change(buf, true, () => {
      buf.cursor = at;
      this.beginInsert(buf);
    });
  }

  private openLine(buf: Buffer, below: boolean): void {
    this.change(buf, true, () => {
      const at = below
        ? lineEnd(buf.text, buf.cursor)
        : lineStart(buf.text, buf.cursor);
      buf.text = splice(buf.text, at, at, '\n');
      buf.cursor = below ? at + 1 : at;
      this.beginInsert(buf);
    });
  }

  private put(buf: Buffer, after: boolean, count: number): void {
    const register = this.register;
    if (!register || register.text === '') {
      this.cancel();
      return;
    }
    this.change(buf, true, () => {
      const { text, cursor } = buf;
      if (register.linewise) {
        const block = Array.from({ length: count }, () => register.text).join(
          '\n',
        );
        const at = after ? lineEnd(text, cursor) : lineStart(text, cursor);
        buf.text = after
          ? splice(text, at, at, `\n${block}`)
          : splice(text, at, at, `${block}\n`);
        buf.cursor = firstNonBlank(buf.text, after ? at + 1 : at);
        return;
      }
      const block = register.text.repeat(count);
      const at =
        after && cursor < lineEnd(text, cursor)
          ? nextGrapheme(text, cursor)
          : cursor;
      buf.text = splice(text, at, at, block);
      buf.cursor = block.includes('\n')
        ? at
        : previousGrapheme(buf.text, at + block.length);
    });
  }

  private join(buf: Buffer, count: number): void {
    this.change(buf, true, () => {
      for (let line = 1; line < Math.max(count, 2); line += 1) {
        const end = lineEnd(buf.text, buf.cursor);
        if (end >= buf.text.length) {
          break;
        }
        const nextEnd = lineEnd(buf.text, end + 1);
        const rest = buf.text
          .slice(end + 1, nextEnd)
          .replace(LEADING_BLANKS, '');
        const current = buf.text.slice(lineStart(buf.text, buf.cursor), end);
        const separator =
          current === '' ||
          TRAILING_BLANK.test(current) ||
          rest === '' ||
          rest.startsWith(')')
            ? ''
            : ' ';
        buf.text = splice(buf.text, end, nextEnd, separator + rest);
        buf.cursor = end;
      }
    });
  }

  private toggleCharacters(buf: Buffer, count: number): void {
    const end = graphemesFrom(buf.text, buf.cursor, count);
    if (end === buf.cursor) {
      this.cancel();
      return;
    }
    this.change(buf, true, () => {
      buf.text = splice(
        buf.text,
        buf.cursor,
        end,
        toggleCase(buf.text.slice(buf.cursor, end)),
      );
      buf.cursor = end;
    });
  }

  private undo(buf: Buffer, count: number): void {
    for (let done = 0; done < count; done += 1) {
      const snapshot = this.undoStack.pop();
      if (!snapshot) {
        break;
      }
      this.redoStack.push({ ...buf });
      Object.assign(buf, snapshot);
    }
    this.cancel();
  }

  private redo(buf: Buffer, count: number): void {
    for (let done = 0; done < count; done += 1) {
      const snapshot = this.redoStack.pop();
      if (!snapshot) {
        break;
      }
      this.undoStack.push({ ...buf });
      Object.assign(buf, snapshot);
    }
    this.cancel();
  }

  private repeatLastChange(buf: Buffer): void {
    const change = this.lastChange;
    this.cancel();
    if (!change) {
      return;
    }
    this.replaying = true;
    for (const key of change.keys) {
      this.normalKey(key, buf);
    }
    if (this.mode === 'insert') {
      const inserted = change.inserted ?? '';
      buf.text = splice(buf.text, buf.cursor, buf.cursor, inserted);
      buf.cursor += inserted.length;
      this.leaveInsert(buf);
    }
    this.replaying = false;
  }

  private selectionRange(buf: Buffer, forceLinewise: boolean): Range {
    const low = Math.min(this.anchor, buf.cursor);
    const high = Math.max(this.anchor, buf.cursor);
    if (this.mode === 'visual-line' || forceLinewise) {
      return {
        start: lineStart(buf.text, low),
        end: lineEnd(buf.text, high),
        linewise: true,
      };
    }
    return { start: low, end: nextGrapheme(buf.text, high), linewise: false };
  }

  private operateSelection(
    operator: Operator,
    forceLinewise: boolean,
    buf: Buffer,
  ): void {
    const range = this.selectionRange(buf, forceLinewise);
    this.mode = 'normal';
    this.operate(operator, range, buf, false);
  }

  private replaceSelection(buf: Buffer): void {
    const register = this.register;
    if (!register) {
      this.cancel();
      return;
    }
    const range = this.selectionRange(buf, false);
    this.mode = 'normal';
    this.change(buf, false, () => {
      this.register = {
        text: buf.text.slice(range.start, range.end),
        linewise: range.linewise,
      };
      buf.text = splice(buf.text, range.start, range.end, register.text);
      buf.cursor = range.start;
    });
  }

  private toggleSelection(buf: Buffer): void {
    const range = this.selectionRange(buf, false);
    this.mode = 'normal';
    this.change(buf, false, () => {
      buf.text = splice(
        buf.text,
        range.start,
        range.end,
        toggleCase(buf.text.slice(range.start, range.end)),
      );
      buf.cursor = range.start;
    });
  }

  private visualKey(rawKey: string, buf: Buffer): void {
    const key = KEY_ALIASES.get(rawKey) ?? rawKey;
    if (this.awaiting) {
      this.awaitedKey(key, buf);
      return;
    }
    if (this.collectDigit(key)) {
      return;
    }
    if (isAwaitingKey(key) || key === 'r' || key === 'i' || key === 'a') {
      this.awaiting = key;
      return;
    }
    if (MOTION_KEYS.has(key)) {
      this.applyMotion(this.resolveMotion(key, buf), buf, key);
      return;
    }
    switch (key) {
      case 'v':
      case 'V': {
        const mode = key === 'v' ? 'visual' : 'visual-line';
        this.mode = this.mode === mode ? 'normal' : mode;
        this.complete(false);
        return;
      }
      case 'o':
        [this.anchor, buf.cursor] = [buf.cursor, this.anchor];
        this.complete(false);
        return;
      case 'd':
      case 'x':
        this.operateSelection('d', false, buf);
        return;
      case 'D':
      case 'X':
        this.operateSelection('d', true, buf);
        return;
      case 'y':
        this.operateSelection('y', false, buf);
        return;
      case 'Y':
        this.operateSelection('y', true, buf);
        return;
      case 'c':
      case 's':
        this.operateSelection('c', false, buf);
        return;
      case 'C':
      case 'S':
      case 'R':
        this.operateSelection('c', true, buf);
        return;
      case 'p':
        this.replaceSelection(buf);
        return;
      case '~':
        this.toggleSelection(buf);
        return;
      default:
        this.cancel();
    }
  }
}
