import { stripAnsi } from '@devastion/pi-lib';

/** The merged log of one process. Pure: no I/O, no timers. */

export type Stream = 'stdout' | 'stderr';

export const MAX_LINE_CHARS = 2000;
export const CUT_MARKER = ' …[cut]';
export const STDERR_PREFIX = '! ';
/** A line still waiting for its `\n` is held at most this long (raw, before ANSI is stripped). */
export const MAX_HELD_CHARS = 4000;

export type ReadOptions = {
  /** Lines before this absolute index are not wanted (the per-process cursor, or 0). */
  readonly from: number;
  readonly filter?: RegExp | undefined;
  readonly limit: number;
};

export type ReadResult = {
  /** The lines to show, after the filter, last `limit`. */
  readonly lines: readonly string[];
  /** Lines in the range before the filter and the limit. */
  readonly count: number;
  /** Lines in the range that the ring buffer already dropped. */
  readonly dropped: number;
  /** The absolute index after the last line: the next cursor. */
  readonly end: number;
};

/** Final state of one line (ANSI already stripped): no trailing `\r`, only the text after the last `\r`. */
function finalState(raw: string): string {
  const segments = raw.replace(/\r+$/u, '').split('\r');
  return segments.at(-1) ?? '';
}

function cut(line: string): string {
  return line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}${CUT_MARKER}` : line;
}

export class LineBuffer {
  readonly #capacity: number;
  readonly #lines: string[] = [];
  readonly #partial: Record<Stream, string> = { stdout: '', stderr: '' };
  /** True when text of the waiting line was dropped to stay under the cap. */
  readonly #overflow: Record<Stream, boolean> = { stdout: false, stderr: false };
  readonly #onLine: ((line: string) => void) | undefined;
  #total = 0;

  public constructor(capacity: number, onLine?: (line: string) => void) {
    this.#capacity = capacity;
    this.#onLine = onLine;
  }

  /** Lines ever added. */
  public get total(): number {
    return this.#total;
  }

  /** Lines the ring buffer lost. */
  public get dropped(): number {
    return this.#total - this.#lines.length;
  }

  /** Adds a chunk of text from one stream. Text after the last `\n` waits for the next chunk. */
  public write(stream: Stream, chunk: string): void {
    // ANSI is stripped per complete line, so a sequence split between chunks still matches.
    const parts = `${this.#partial[stream]}${chunk}`.split('\n');
    const rest = parts.pop() ?? '';
    for (const [index, raw] of parts.entries()) {
      this.#add(stream, raw, index === 0 && this.#overflow[stream]);
    }
    if (parts.length > 0) {
      this.#overflow[stream] = false;
    }
    this.#hold(stream, rest);
  }

  /** Keeps the unfinished line, bounded: only the text after its last `\r` counts anyway. */
  #hold(stream: Stream, rest: string): void {
    let held = rest;
    if (held.length > MAX_HELD_CHARS) {
      const body = held.replace(/\r+$/u, '');
      held = `${body.slice(body.lastIndexOf('\r') + 1)}${held.slice(body.length)}`;
    }
    if (held.length > MAX_HELD_CHARS) {
      held = held.slice(0, MAX_HELD_CHARS);
      this.#overflow[stream] = true;
    }
    this.#partial[stream] = held;
  }

  /** Turns the text still waiting (a last line without `\n`) into lines. Call at stream end. */
  public flush(): void {
    for (const stream of ['stdout', 'stderr'] as const) {
      const rest = this.#partial[stream];
      const overflow = this.#overflow[stream];
      this.#partial[stream] = '';
      this.#overflow[stream] = false;
      if (rest !== '') {
        this.#add(stream, rest, overflow);
      }
    }
  }

  /** The last `count` lines. */
  public tail(count: number): readonly string[] {
    return this.#lines.slice(Math.max(0, this.#lines.length - count));
  }

  public read(options: ReadOptions): ReadResult {
    const start = this.dropped;
    const from = Math.max(options.from, 0);
    const first = Math.max(from, start);
    const range = this.#lines.slice(first - start);
    const { filter } = options;
    const matching = filter === undefined ? range : range.filter((line) => filter.test(line));
    return {
      lines: matching.slice(Math.max(0, matching.length - options.limit)),
      count: range.length,
      dropped: Math.max(0, start - from),
      end: this.#total,
    };
  }

  #add(stream: Stream, raw: string, overflowed: boolean): void {
    const state = finalState(stripAnsi(raw));
    const text =
      overflowed && state.length <= MAX_LINE_CHARS ? `${state}${CUT_MARKER}` : cut(state);
    const line = stream === 'stderr' ? `${STDERR_PREFIX}${text}` : text;
    this.#lines.push(line);
    this.#total += 1;
    if (this.#lines.length > this.#capacity) {
      this.#lines.shift();
    }
    this.#onLine?.(line);
  }
}
