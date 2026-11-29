/* oxlint-disable typescript/prefer-readonly-parameter-types -- the Scanner instance and the output Set are mutable accumulators */
/**
 * Heuristic command segmenting. It is not a shell parser: it splits on common operators outside
 * quotes, descends into `$(…)`, backticks and `sh -c` style payloads, and flags what it cannot
 * follow with {@link UNPARSABLE}. Known limits: heredocs, aliases, functions, variable indirection,
 * process substitution and `{a,b}` brace expansion are not understood.
 */
export const UNPARSABLE = '__UNPARSABLE__';

const MAX_DEPTH = 3;
const PAIR = 2;

type Quote = '' | "'" | '"';

/** Case-insensitive pattern used by every shell rule and allow entry. */
export function compileShellPattern(source: string): RegExp {
  return new RegExp(source, 'iu');
}

/** Index just after the quote that closes the one opened at `start`; the text length when open. */
function skipQuoted(text: string, start: number): number {
  const quote = text.charAt(start);
  let i = start + 1;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === '\\' && quote === '"') {
      i += PAIR;
    } else if (ch === quote) {
      return i + 1;
    } else {
      i += 1;
    }
  }
  return text.length;
}

function parenStep(text: string, i: number): { next: number; delta: number } {
  const ch = text.charAt(i);
  if (ch === '\\') {
    return { next: i + PAIR, delta: 0 };
  }
  if (ch === "'" || ch === '"') {
    return { next: skipQuoted(text, i), delta: 0 };
  }
  if (ch === '(') {
    return { next: i + 1, delta: 1 };
  }
  return { next: i + 1, delta: ch === ')' ? -1 : 0 };
}

/** Index of the `)` that closes the `(` at `from`, or -1. */
function findSubstitutionEnd(text: string, from: number): number {
  let depth = 0;
  let i = from;
  while (i < text.length) {
    const step = parenStep(text, i);
    depth += step.delta;
    if (depth === 0) {
      return i;
    }
    i = step.next;
  }
  return -1;
}

function findBacktickEnd(text: string, from: number): number {
  let i = from + 1;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === '`') {
      return i;
    }
    i += ch === '\\' ? PAIR : 1;
  }
  return -1;
}

function isDoubleOperator(ch: string, next: string): boolean {
  return (ch === '&' && next === '&') || (ch === '|' && next === '|');
}

function isRedirectAmpersand(text: string, pos: number): boolean {
  return text.charAt(pos + 1) === '>' || text.charAt(pos - 1) === '>';
}

/** Width of the command separator at `pos` outside quotes, or 0. */
function separatorWidth(text: string, pos: number): number {
  const ch = text.charAt(pos);
  if (isDoubleOperator(ch, text.charAt(pos + 1))) {
    return PAIR;
  }
  if (ch === ';' || ch === '\n' || ch === '|') {
    return 1;
  }
  return Number(ch === '&' && !isRedirectAmpersand(text, pos));
}

class Scanner {
  public readonly parts: string[] = [];
  public readonly inner: string[] = [];
  public balanced = true;
  private readonly text: string;
  private pos = 0;
  private current = '';
  private quote: Quote = '';

  public constructor(text: string) {
    this.text = text;
  }

  public run(): this {
    while (this.pos < this.text.length) {
      this.step();
    }
    this.balanced &&= this.quote === '';
    this.flush();
    return this;
  }

  private step(): void {
    const ch = this.text.charAt(this.pos);
    if (this.quote === "'") {
      this.quote = ch === "'" ? '' : this.quote;
      this.take(1);
    } else if (ch === '\\') {
      this.take(PAIR);
    } else if (!this.substitution(ch)) {
      this.plain(ch);
    }
  }

  private plain(ch: string): void {
    if (ch === '"' || (ch === "'" && this.quote === '')) {
      this.quote = this.quote === '' ? ch : '';
      this.take(1);
    } else if (this.quote === '' && separatorWidth(this.text, this.pos) > 0) {
      this.separate(separatorWidth(this.text, this.pos));
    } else {
      this.take(1);
    }
  }

  /** Handle `$(…)` and backticks, which run inside double quotes too. */
  private substitution(ch: string): boolean {
    if (ch === '$' && this.text.charAt(this.pos + 1) === '(') {
      this.capture(findSubstitutionEnd(this.text, this.pos + 1), PAIR);
      return true;
    }
    if (ch === '`') {
      this.capture(findBacktickEnd(this.text, this.pos), 1);
      return true;
    }
    return false;
  }

  private capture(end: number, openWidth: number): void {
    if (end === -1) {
      this.balanced = false;
      this.take(this.text.length - this.pos);
      return;
    }
    this.inner.push(this.text.slice(this.pos + openWidth, end));
    this.take(end + 1 - this.pos);
  }

  private take(count: number): void {
    this.current += this.text.slice(this.pos, this.pos + count);
    this.pos += count;
  }

  private separate(width: number): void {
    this.flush();
    this.pos += width;
  }

  private flush(): void {
    const part = this.current.trim();
    if (part !== '') {
      this.parts.push(part);
    }
    this.current = '';
  }
}

const WRAPPERS = String.raw`(?:(?:sudo|exec|command|time|nohup)\s+)*`;
const SHELL_C = new RegExp(
  String.raw`^${WRAPPERS}(?:\S*/)?(?:bash|sh|zsh|dash|ksh)\s+(?:-\S+\s+)*?-[a-z]*c\s+(?<rest>[\s\S]+)$`,
  'iu',
);
const PWSH_C = new RegExp(
  String.raw`^${WRAPPERS}(?:\S*[/\\])?(?:pwsh|powershell)(?:\.exe)?\s+(?:-\S+\s+)*?-c(?:ommand)?\s+(?<rest>[\s\S]+)$`,
  'iu',
);
const EVAL = /^eval\s+(?<rest>[\s\S]+)$/iu;
const DOUBLE_QUOTED = /^"(?<body>(?:[^"\\]|\\.)*)"/su;
const SINGLE_QUOTED = /^'(?<body>[^']*)'/u;
const ESCAPED = /\\(?<char>.)/gsu;

function unquoteLeading(rest: string): string {
  const double = DOUBLE_QUOTED.exec(rest)?.groups?.['body'];
  const body = double?.replaceAll(ESCAPED, '$<char>') ?? SINGLE_QUOTED.exec(rest)?.groups?.['body'];
  return body ?? rest;
}

function payloadsOf(part: string): string[] {
  return [SHELL_C, PWSH_C, EVAL].flatMap((pattern) => {
    const rest = pattern.exec(part)?.groups?.['rest'];
    return rest === undefined ? [] : [unquoteLeading(rest.trim())];
  });
}

function nestedTexts(scanner: Scanner): string[] {
  return [...scanner.parts.flatMap(payloadsOf), ...scanner.inner];
}

function expand(text: string, depth: number, out: Set<string>): void {
  if (depth > MAX_DEPTH) {
    out.add(UNPARSABLE);
    return;
  }
  const scanner = new Scanner(text).run();
  for (const found of scanner.balanced ? scanner.parts : [UNPARSABLE, ...scanner.parts]) {
    out.add(found);
  }
  for (const piece of nestedTexts(scanner)) {
    expand(piece, depth + 1, out);
  }
}

/** The full command first, then every sub-command the heuristics can find. Deduplicated. */
export function segments(command: string): string[] {
  const out = new Set<string>([command.trim()]);
  expand(command, 0, out);
  return [...out];
}
