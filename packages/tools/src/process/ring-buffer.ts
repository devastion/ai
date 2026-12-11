const MAX_LINE_CHARS = 2000;

export interface LinesSince {
  lines: Array<string>;
  next: number;
  dropped: number;
}

export class RingBuffer {
  readonly capacity: number;
  #lines: Array<string> = [];
  #partial = '';
  #completed = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  get completed(): number {
    return this.#completed;
  }

  get hasPartialLine(): boolean {
    return this.#partial !== '';
  }

  get partialLine(): string {
    return this.#partial;
  }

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

  snapshot(): Array<string> {
    return this.#partial === ''
      ? [...this.#lines]
      : [...this.#lines, this.#partial];
  }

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
