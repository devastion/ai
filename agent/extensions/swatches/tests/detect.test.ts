import { describe, expect, it } from 'vitest';

import { findColors } from '../src/detect.ts';

function rgbs(text: string): Array<readonly number[]> {
  return findColors(text).map((match) => match.rgb);
}

describe('findColors', () => {
  it('finds a six-digit colour with its range', () => {
    expect(findColors('colour #ff8800 here')).toStrictEqual([{ start: 7, end: 14, rgb: [255, 136, 0] }]);
  });

  it('expands three digits and accepts a hex letter or identical digits', () => {
    expect(rgbs('#fff')).toStrictEqual([[255, 255, 255]]);
    expect(rgbs('#111')).toStrictEqual([[17, 17, 17]]);
    expect(rgbs('#ABC')).toStrictEqual([[170, 187, 204]]);
  });

  it.each(['issue #123', 'https://x.dev/#abc', '&#123;', '#fade-in', '#1234567', '## ff8800', '##fff', 'a#fff'])(
    'keeps %j plain',
    (text) => {
      expect(findColors(text)).toStrictEqual([]);
    },
  );

  it('ignores alpha for the colour but keeps the digits in the range', () => {
    expect(findColors('#11223344')).toStrictEqual([{ start: 0, end: 9, rgb: [17, 34, 51] }]);
  });

  it('keeps Markdown link targets plain but not parenthesised prose', () => {
    expect(findColors('[x](#abc)')).toStrictEqual([]);
    expect(rgbs('(#abc)')).toStrictEqual([[170, 187, 204]]);
  });

  it('finds several colours, including in CSS', () => {
    expect(rgbs('a{color:#fff;background:#000080}')).toStrictEqual([
      [255, 255, 255],
      [0, 0, 128],
    ]);
  });

  it('follows a half-typed colour while streaming', () => {
    expect(rgbs('#ff8')).toStrictEqual([[255, 255, 136]]);
    expect(findColors('#ff88')).toStrictEqual([]);
    expect(findColors('#ff880')).toStrictEqual([]);
    expect(rgbs('#ff8800')).toStrictEqual([[255, 136, 0]]);
  });

  it('stays fast on long hex runs', () => {
    const text = `#${'a'.repeat(200_000)}`;

    expect(findColors(text)).toStrictEqual([]);
  });
});
