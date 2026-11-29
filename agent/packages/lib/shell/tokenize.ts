import { UNPARSABLE, UnparsableError } from './unparsable.ts';

/** One word of a simple command, after quote removal. */
export type Word = {
  readonly text: string;
  /** True when an unquoted `$` or glob character (`*`, `?`, `[`) makes the final text unknown. */
  readonly dynamic: boolean;
};

/** A redirect (`op` includes a leading fd, e.g. `2>` or `>&`) or a background `&` (no target). */
export type Operator = { readonly op: string; readonly target?: Word };

/** One simple command: its words (redirects and their targets excluded) and its operators. */
export type SimpleCommand = {
  readonly words: readonly Word[];
  readonly ops: readonly Operator[];
};

const PAIR = 2;
const FD = /^\d+$/u;
/** Backslash, parentheses, `{` and backtick: escapes, groups, expansions the tokenizer will not follow. */
const UNFOLLOWED = new Set(['\\', '(', ')', '{', '`']);
const GLOB = new Set(['*', '?', '[']);
const OPERATORS = new Set(['|', ';', '&', '<', '>']);

function fail(): never {
  throw new UnparsableError();
}

const EXTENDS: Readonly<Record<string, string>> = { '<': '&>', '>': '&>|' };

/** The redirect symbol at `ch` followed by `next`; `<<` (heredoc) and `(` (substitution) fail. */
function redirectSymbol(ch: string, next: string): string {
  if (next === '(' || (ch === '<' && next === '<')) {
    return fail();
  }
  return next !== '' && EXTENDS[ch]?.includes(next) === true ? ch + next : ch;
}

class Lexer {
  public readonly commands: SimpleCommand[] = [];
  private readonly text: string;
  private pos = 0;
  private words: Word[] = [];
  private ops: Operator[] = [];
  private cur = '';
  private started = false;
  private quoted = false;
  private dynamic = false;
  private pending: string | undefined;

  public constructor(text: string) {
    this.text = text;
  }

  public run(): this {
    while (this.pos < this.text.length) {
      this.step();
    }
    this.endCommand();
    return this;
  }

  private peek(offset = 1): string {
    return this.text.charAt(this.pos + offset);
  }

  private step(): void {
    const ch = this.text.charAt(this.pos);
    if (ch === ' ' || ch === '\t') {
      this.endWord();
      this.pos += 1;
    } else if (ch === '\n') {
      this.endCommand();
      this.pos += 1;
    } else if (ch === "'") {
      this.single();
    } else if (ch === '"') {
      this.double();
    } else {
      this.unquoted(ch);
    }
  }

  private unquoted(ch: string): void {
    if (UNFOLLOWED.has(ch) || (ch === '#' && !this.started)) {
      fail();
    } else if (OPERATORS.has(ch)) {
      this.operator(ch);
    } else if (ch === '$') {
      this.dollar();
    } else {
      this.dynamic ||= GLOB.has(ch);
      this.add(ch);
    }
  }

  private operator(ch: string): void {
    if (ch === '&') {
      this.ampersand();
    } else if (ch === '<' || ch === '>') {
      this.redirect(ch);
    } else {
      this.separator(ch === '|' && (this.peek() === '|' || this.peek() === '&') ? PAIR : 1);
    }
  }

  private add(ch: string): void {
    this.cur += ch;
    this.started = true;
    this.pos += 1;
  }

  private dollar(): void {
    const next = this.peek();
    if (next === '(' || next === '{' || next === "'") {
      fail();
    }
    this.dynamic = true;
    this.add('$');
  }

  private single(): void {
    const end = this.text.indexOf("'", this.pos + 1);
    if (end === -1) {
      fail();
    }
    this.cur += this.text.slice(this.pos + 1, end);
    this.started = true;
    this.quoted = true;
    this.pos = end + 1;
  }

  private double(): void {
    this.started = true;
    this.quoted = true;
    this.pos += 1;
    while (this.pos < this.text.length) {
      const ch = this.text.charAt(this.pos);
      if (ch === '"') {
        this.pos += 1;
        return;
      }
      if (
        ch === '\\' ||
        ch === '`' ||
        (ch === '$' && (this.peek() === '(' || this.peek() === '{'))
      ) {
        fail();
      }
      if (ch === '$') {
        this.dynamic = true;
      }
      this.cur += ch;
      this.pos += 1;
    }
    fail();
  }

  private separator(width: number): void {
    this.endCommand();
    this.pos += width;
  }

  private ampersand(): void {
    const next = this.peek();
    if (next === '&') {
      this.separator(PAIR);
    } else if (next === '>') {
      this.endWord();
      const op = this.peek(PAIR) === '>' ? '&>>' : '&>';
      this.startRedirect(op, op);
    } else {
      this.endWord();
      this.ops.push({ op: '&' });
      this.separator(1);
    }
  }

  private redirect(ch: string): void {
    const fd = this.started && !this.quoted && !this.dynamic && FD.test(this.cur) ? this.cur : '';
    if (fd === '') {
      this.endWord();
    } else {
      this.resetWord();
    }
    const symbol = redirectSymbol(ch, this.peek());
    this.startRedirect(`${fd}${symbol}`, symbol);
  }

  /** `op` carries the fd digits already consumed; `symbol` is the part still in the text. */
  private startRedirect(op: string, symbol: string): void {
    if (this.pending !== undefined) {
      fail();
    }
    this.pending = op;
    this.pos += symbol.length;
  }

  private resetWord(): void {
    this.cur = '';
    this.started = false;
    this.quoted = false;
    this.dynamic = false;
  }

  private endWord(): void {
    if (!this.started) {
      return;
    }
    const word: Word = { text: this.cur, dynamic: this.dynamic };
    this.resetWord();
    if (this.pending === undefined) {
      this.words.push(word);
    } else {
      this.ops.push({ op: this.pending, target: word });
      this.pending = undefined;
    }
  }

  private endCommand(): void {
    this.endWord();
    if (this.pending !== undefined) {
      fail();
    }
    if (this.words.length > 0 || this.ops.length > 0) {
      this.commands.push({ words: this.words, ops: this.ops });
    }
    this.words = [];
    this.ops = [];
  }
}

/**
 * Splits a command into simple commands with quotes removed, for allowlist decisions. Pipes, `&&`,
 * `||`, `;`, `&` and newlines separate commands. Redirects and `&` come back as operators. It
 * returns {@link UNPARSABLE} for everything it cannot follow: heredocs, here-strings, process
 * substitution, command substitution, `$'…'`, `${…}`, backslashes, brace expansion, groups,
 * subshells, comments and unclosed quotes.
 */
export function tokenize(command: string): readonly SimpleCommand[] | typeof UNPARSABLE {
  try {
    return new Lexer(command).run().commands;
  } catch (error: unknown) {
    if (error instanceof UnparsableError) {
      return UNPARSABLE;
    }
    throw error;
  }
}
