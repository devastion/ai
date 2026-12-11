import { describe, expect, it } from 'vite-plus/test';
import { RingBuffer } from '../src/process/ring-buffer.ts';

describe('RingBuffer', () => {
  it('keeps only the newest lines and numbers lines absolutely', () => {
    const buffer = new RingBuffer(3);
    buffer.push('1\n2\n3\n4\n5\n');
    expect(buffer.snapshot()).toEqual(['3', '4', '5']);
    expect(buffer.completed).toBe(5);
  });

  it('joins a line split across chunks and shows the unfinished one last', () => {
    const buffer = new RingBuffer(10);
    buffer.push('listen');
    expect(buffer.snapshot()).toEqual(['listen']);
    buffer.push('ing on 3000\r\nsecond');
    expect(buffer.snapshot()).toEqual(['listening on 3000', 'second']);
    expect(buffer.completed).toBe(1);
    buffer.flush();
    expect(buffer.completed).toBe(2);
  });

  it('returns what is new since a cursor and how much was dropped', () => {
    const buffer = new RingBuffer(3);
    buffer.push('a\nb\n');
    const first = buffer.since(0);
    expect(first).toEqual({ lines: ['a', 'b'], next: 2, dropped: 0 });
    buffer.push('c\nd\ne\nf\n');
    expect(buffer.since(first.next)).toEqual({
      lines: ['d', 'e', 'f'],
      next: 6,
      dropped: 1,
    });
    expect(buffer.since(6)).toEqual({ lines: [], next: 6, dropped: 0 });
  });

  it('cuts lines over 2000 characters', () => {
    const buffer = new RingBuffer(2);
    buffer.push(`${'x'.repeat(2500)}\n`);
    expect(buffer.snapshot()[0]).toBe(`${'x'.repeat(2000)}…`);
  });
});
