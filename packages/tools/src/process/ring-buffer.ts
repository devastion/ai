// The newest lines of a process's output: a fixed number of lines, older ones dropped, with absolute line numbers so a
// reader can ask for "everything since my last read" and be told how much was lost in between.
const MAX_LINE_CHARS = 2000;

export interface LinesSince {
  lines: Array<string>;
  /** Pass this to the next call. */
  next: number;
  /** How many lines after `cursor` were dropped before they could be read. */
  dropped: number;
}

export class RingBuffer {
  readonly capacity: number;
  #lines: Array<string> = [];
  #partial = '';
  /** Lines completed so far, dropped ones included: the absolute number of the next line. */
  #completed = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  get completed(): number {
    return this.#completed;
  }

  /** Whether the last line is unfinished (the output so far did not end with a newline). */
  get hasPartialLine(): boolean {
    return this.#partial !== '';
  }

  /** Adds output; lines end at "\n" ("\r\n" too). Lines over 2000 characters are cut. */
  push(chunk: string): void {
    const parts = (this.#partial + chunk).split('\n');
    this.#partial = parts.pop() ?? '';
    for (const part of parts) {
      this.#complete(part.endsWith('\r') ? part.slice(0, -1) : part);
    }
    if (this.#partial.length > MAX_LINE_CHARS) {
      this.#complete(this.#partial);
      this.#partial = '';
    }
  }

  /** Ends the unfinished last line, for when the process has exited. */
  flush(): void {
    if (this.#partial !== '') {
      this.#complete(this.#partial);
      this.#partial = '';
    }
  }

  #complete(line: string): void {
    this.#lines.push(
      line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line,
    );
    this.#completed += 1;
    if (this.#lines.length > this.capacity) {
      this.#lines.shift();
    }
  }

  /** Every kept line, with the unfinished one last. */
  snapshot(): Array<string> {
    return this.#partial === ''
      ? [...this.#lines]
      : [...this.#lines, this.#partial];
  }

  /** The completed lines from absolute line number `cursor` on. */
  since(cursor: number): LinesSince {
    const first = this.#completed - this.#lines.length;
    const start = Math.max(cursor, first);
    return {
      lines: this.#lines.slice(start - first),
      next: this.#completed,
      dropped: start - cursor,
    };
  }
}
