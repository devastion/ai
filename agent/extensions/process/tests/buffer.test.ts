import { describe, expect, it } from 'vitest';

import { CUT_MARKER, LineBuffer, MAX_HELD_CHARS, MAX_LINE_CHARS } from '../src/buffer.ts';

function read(buffer: LineBuffer, from = 0, limit = 100, filter?: RegExp): ReturnType<LineBuffer['read']> {
  return buffer.read({ from, limit, filter });
}

describe('lineBuffer', () => {
  it('splits chunks into lines and joins a line split across chunks', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', 'one\ntw');
    buffer.write('stdout', 'o\nthree');

    expect(read(buffer).lines).toStrictEqual(['one', 'two']);

    buffer.flush();

    expect(read(buffer).lines).toStrictEqual(['one', 'two', 'three']);
  });

  it('prefixes stderr lines and keeps the streams apart', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', 'a');
    buffer.write('stderr', 'oops\n');
    buffer.write('stdout', 'b\n');

    expect(read(buffer).lines).toStrictEqual(['! oops', 'ab']);
  });

  it('strips ANSI and keeps the text after the last carriage return', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', '\u001B[32mgreen\u001B[0m\n10%\r50%\r100%\r\nwin\r\n');

    expect(read(buffer).lines).toStrictEqual(['green', '100%', 'win']);
  });

  it('cuts long lines', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', `${'x'.repeat(MAX_LINE_CHARS + 5)}\n`);

    expect(read(buffer).lines[0]).toBe(`${'x'.repeat(MAX_LINE_CHARS)}${CUT_MARKER}`);
  });

  it('drops the oldest lines past the capacity and counts them', () => {
    const buffer = new LineBuffer(3);
    buffer.write('stdout', '1\n2\n3\n4\n5\n');

    expect(buffer.dropped).toBe(2);
    expect(read(buffer)).toMatchObject({ lines: ['3', '4', '5'], count: 3, dropped: 2, end: 5 });
  });

  it('reads from a cursor and reports lines lost since it', () => {
    const buffer = new LineBuffer(3);
    buffer.write('stdout', '1\n2\n');
    const first = read(buffer);
    buffer.write('stdout', '3\n4\n5\n');
    const next = read(buffer, first.end);

    expect(next).toMatchObject({ lines: ['3', '4', '5'], count: 3, dropped: 0 });

    buffer.write('stdout', '6\n7\n8\n9\n');

    expect(read(buffer, next.end)).toMatchObject({ lines: ['7', '8', '9'], dropped: 1 });
  });

  it('filters, then keeps the last lines', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', 'e1\nok\ne2\nok\ne3\n');

    expect(read(buffer, 0, 2, /^e/u)).toMatchObject({ lines: ['e2', 'e3'], count: 5 });
  });

  it('calls onLine for each finished line', () => {
    const seen: string[] = [];
    const buffer = new LineBuffer(10, (line) => {
      seen.push(line);
    });
    buffer.write('stderr', 'x\ny');
    buffer.flush();

    expect(seen).toStrictEqual(['! x', '! y']);
  });

  it('returns the tail', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', '1\n2\n3\n');

    expect(buffer.tail(2)).toStrictEqual(['2', '3']);
    expect(buffer.tail(10)).toStrictEqual(['1', '2', '3']);
  });

  it('strips an ANSI sequence that is split between two chunks', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', 'red \u001B[3');
    buffer.write('stdout', '1mtext\u001B[0m\n');

    expect(read(buffer).lines).toStrictEqual(['red text']);
  });

  it('bounds an unfinished line made of carriage-return updates', () => {
    const buffer = new LineBuffer(10);
    const update = `progress ${'#'.repeat(50)}\r`;
    for (let step = 0; step < 500; step += 1) {
      buffer.write('stdout', update);
    }
    buffer.write('stdout', 'done\n');

    expect(read(buffer).lines).toStrictEqual(['done']);
  });

  it('keeps a carriage return that ends a chunk in front of the newline of the next', () => {
    const buffer = new LineBuffer(10);
    buffer.write('stdout', `${'x'.repeat(MAX_HELD_CHARS + 10)}\r`);
    buffer.write('stdout', '\n');

    expect(read(buffer).lines[0]).toBe(`${'x'.repeat(MAX_LINE_CHARS)}${CUT_MARKER}`);
  });

  it('bounds an endless line and marks it cut', () => {
    const buffer = new LineBuffer(10);
    for (let step = 0; step < 100; step += 1) {
      buffer.write('stdout', 'y'.repeat(1000));
    }
    buffer.write('stdout', '\n');
    buffer.write('stdout', 'next\n');

    expect(read(buffer).lines).toStrictEqual([`${'y'.repeat(MAX_LINE_CHARS)}${CUT_MARKER}`, 'next']);
  });
});
