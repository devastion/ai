import { describe, expect, it } from 'vitest';

import type { NumberedBlock } from '../src/numbering.ts';
import { buildPicker, completions, describeBlock } from '../src/pick.ts';

function block(number: number, code = `line ${number}`, lang = 'ts'): NumberedBlock {
  return { number, lang, code };
}

function many(count: number): NumberedBlock[] {
  return Array.from({ length: count }, (_, at) => block(at + 1));
}

describe('describeBlock', () => {
  it('shows number, language, line count and the first non-blank line', () => {
    expect(describeBlock(block(2, '\n  a\nb', 'sh'))).toBe('[2] sh, 3 lines: a');
  });

  it('uses text without a language and singular for one line', () => {
    expect(describeBlock(block(1, 'x', ''))).toBe('[1] text, 1 line: x');
  });

  it('cuts the preview to 60 characters', () => {
    const text = describeBlock(block(1, 'y'.repeat(100)));

    expect(text.split(': ')[1]).toHaveLength(60);
  });
});

describe('buildPicker', () => {
  it('lists newest first and maps labels back to numbers', () => {
    const picker = buildPicker(many(3));

    expect(picker.options.map((label) => picker.byLabel.get(label))).toStrictEqual([3, 2, 1]);
  });

  it('caps at 50 and notes the older blocks', () => {
    const picker = buildPicker(many(55));

    expect(picker.options).toHaveLength(51);
    expect(picker.options.at(-1)).toBe('… 5 older blocks; use /code N');
    expect(picker.byLabel.size).toBe(50);
  });
});

describe('completions', () => {
  it('offers last, list and the newest 20 numbers', () => {
    const items = completions(many(30), '');

    expect(items.map((item) => item.value)).toStrictEqual([
      'last',
      'list',
      ...Array.from({ length: 20 }, (_, at) => String(30 - at)),
    ]);
  });

  it('filters by prefix', () => {
    expect(completions(many(12), '1').map((item) => item.value)).toStrictEqual(['12', '11', '10', '1']);
    expect(completions(many(3), 'l').map((item) => item.value)).toStrictEqual(['last', 'list']);
    expect(completions(many(3), 'zz')).toStrictEqual([]);
  });
});
