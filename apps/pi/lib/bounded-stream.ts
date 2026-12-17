// oxlint-disable no-control-regex

const reset = '\u001B[0m';

const longestSequence = 4096;

export interface BoundedStreamOptions {
  maxBytes: number;

  headShare?: number;

  marker?: (omittedBytes: number) => string;
}

const introducer = /[\u001B\u0090\u0098\u009B\u009D-\u009F]/u;

function sequenceStart(text: string, from = 0): number {
  const at = text.slice(from).search(introducer);
  return at < 0 ? -1 : from + at;
}

function sequenceEnd(text: string, start: number): number | undefined {
  const escaped = text[start] === '\u001B';
  const kind = escaped ? text[start + 1] : text[start];
  const body = start + (escaped ? 2 : 1);
  if (kind === undefined) {
    return undefined;
  }
  let end: RegExp;
  if (kind === '[' || kind === '\u009B') {
    end = /[@-~]/u;
  } else if (kind === ']' || kind === '\u009D') {
    end = /[\u0007\u009C]|\u001B\\/u;
  } else if (/[PX^_\u0090\u0098\u009E\u009F]/u.test(kind)) {
    end = /\u009C|\u001B\\/u;
  } else {
    return body;
  }
  const match = end.exec(text.slice(body));
  return match ? body + match.index + match[0].length : undefined;
}

function* sequences(text: string) {
  let start = sequenceStart(text);
  while (start >= 0) {
    const end = sequenceEnd(text, start);
    yield { start, end };
    if (end === undefined) {
      return;
    }
    start = sequenceStart(text, end);
  }
}

function prefix(text: string, budget: number): string {
  const bytes = Buffer.from(text);
  let size = Math.min(budget, bytes.length);
  while (size > 0 && ((bytes[size] ?? 0) & 0xc0) === 0x80) {
    size--;
  }
  const cut = bytes.toString('utf8', 0, size);
  for (const { start, end } of sequences(cut)) {
    if (end === undefined) {
      return cut.slice(0, start);
    }
  }
  return cut;
}

function suffix(text: string, budget: number): string {
  const bytes = Buffer.from(text);
  if (bytes.length <= budget) {
    return text;
  }
  let from = bytes.length - budget;
  while (from < bytes.length && ((bytes[from] ?? 0) & 0xc0) === 0x80) {
    from++;
  }
  const cut = text.length - bytes.toString('utf8', from).length;
  for (const { start, end = text.length } of sequences(text)) {
    if (start >= cut) {
      break;
    }
    if (end > cut) {
      return text.slice(end);
    }
  }
  return text.slice(cut);
}

export class BoundedStreamBuffer {
  private readonly headBytes: number;
  private readonly tailBytes: number;
  private readonly maxBytes: number;
  private readonly marker: (omittedBytes: number) => string;
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  private head: string | undefined;

  private tail = '';
  private tailSize = 0;

  private pending = '';
  private total = 0;

  constructor({ maxBytes, headShare = 0.5, marker }: BoundedStreamOptions) {
    if (!Number.isFinite(maxBytes) || maxBytes < 1) {
      throw new RangeError('maxBytes must be a positive number.');
    }
    this.maxBytes = Math.floor(maxBytes);
    this.headBytes = Math.floor(
      this.maxBytes * Math.min(1, Math.max(0, headShare)),
    );
    this.tailBytes = this.maxBytes - this.headBytes;
    this.marker = marker ?? ((bytes) => `\n[${bytes} bytes omitted]\n`);
  }

  append(chunk: Uint8Array): void {
    this.push(this.decoder.decode(chunk, { stream: true }));
  }

  finish(): string {
    this.push(this.decoder.decode());

    this.pending = '';
    if (this.head === undefined) {
      return this.tail;
    }
    const tail = suffix(this.tail, this.tailBytes);
    const omitted =
      this.total - Buffer.byteLength(this.head) - Buffer.byteLength(tail);
    const gap = this.marker(omitted);

    const styled = introducer.test(this.head) || introducer.test(tail);
    return styled
      ? this.head + reset + gap + tail + reset
      : this.head + gap + tail;
  }

  private push(decoded: string): void {
    let text = this.pending + decoded;
    this.pending = '';
    for (const { start, end } of sequences(text)) {
      if (end === undefined) {
        const open = text.slice(start);

        this.pending =
          open.length > longestSequence
            ? open.slice(0, 2) + open.slice(-1)
            : open;
        text = text.slice(0, start);
      }
    }
    if (!text) {
      return;
    }
    const size = Buffer.byteLength(text);
    this.total += size;
    this.tail += text;
    this.tailSize += size;
    if (this.head === undefined) {
      if (this.tailSize <= this.maxBytes) {
        return;
      }
      this.head = prefix(this.tail, this.headBytes);
      this.tail = this.tail.slice(this.head.length);
      this.tailSize -= Buffer.byteLength(this.head);
    }

    if (this.tailSize > 2 * this.tailBytes) {
      this.tail = suffix(this.tail, this.tailBytes);
      this.tailSize = Buffer.byteLength(this.tail);
    }
  }
}
