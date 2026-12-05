import { stripTerminalSequences } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { createFakePi } from './fake-pi.ts';

describe('swatches transformer', () => {
  it('registers one transformer for assistant messages', () => {
    const fake = createFakePi();

    expect(fake.registrations).toHaveLength(1);
    expect(fake.registrations[0]?.options).toStrictEqual({ messageTypes: ['assistant'] });
  });

  it('paints colours on a 24-bit terminal and keeps the text', () => {
    const fake = createFakePi({ isTrueColor: () => true });
    const out = fake.transform('colour #ff8800 here');

    expect(out).toContain('\u001B[48;2;255;136;0m');
    expect(stripTerminalSequences(out)).toBe('colour #ff8800 here');
  });

  it('returns the Markdown unchanged without 24-bit colour', () => {
    const fake = createFakePi({ isTrueColor: () => false });

    expect(fake.transform('colour #ff8800 here')).toBe('colour #ff8800 here');
  });

  it('paints a half-typed colour while streaming and updates as digits arrive', () => {
    const fake = createFakePi({ isTrueColor: () => true });

    expect(fake.transform('#ff8', true)).toContain('48;2;255;255;136');
    expect(fake.transform('#ff88', true)).toBe('#ff88');
    expect(fake.transform('#ff8800', true)).toContain('48;2;255;136;0');
  });

  it('returns the input when the detector throws', () => {
    const fake = createFakePi({
      isTrueColor: () => true,
      locate: () => {
        throw new Error('boom');
      },
    });

    expect(fake.transform('#ff8800')).toBe('#ff8800');
  });

  it('returns the input when the colour check throws', () => {
    const fake = createFakePi({
      isTrueColor: () => {
        throw new Error('boom');
      },
    });

    expect(fake.transform('#ff8800')).toBe('#ff8800');
  });
});
