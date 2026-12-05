import { stripVTControlCharacters } from 'node:util';

import { describe, expect, it } from 'vitest';

import { PI_TUI_MEASURE } from '../src/footer.ts';
import { layout } from '../src/layout.ts';

describe('tiny widths and empty groups', () => {
  it.each([
    [1, '…'],
    [3, '界…'],
    [5, '界abc'],
    [6, ' 界abc'],
    [8, '…  界abc'],
  ] as const)('gives the ANSI-styled wide right group priority at %d columns', (width, expected) => {
    const [line = ''] = layout(
      [
        {
          left: [{ id: 'path', text: '\u001B[33m左側\u001B[0m' }],
          right: [{ id: 'model', text: '\u001B[38;2;10;20;30m界abc\u001B[0m' }],
        },
      ],
      width,
      PI_TUI_MEASURE,
    );

    expect(stripVTControlCharacters(line)).toBe(expected);
    expect(PI_TUI_MEASURE.width(line)).toBe(width);
    expect(line).toContain(width === 1 ? '\u001B[0m…' : '\u001B[38;2;10;20;30m');
    expect(line.endsWith('\u001B[0m')).toStrictEqual(true);
  });

  it('does not drop an exactly fitting optional item when the other group is empty', () => {
    const left = [{ id: 'skills', text: '界' }] as const;
    const right = [{ id: 'rate', text: '\u001B[32m界\u001B[0m' }] as const;

    expect(
      layout(
        [
          { left, right: [] },
          { left: [], right },
        ],
        2,
        PI_TUI_MEASURE,
      ),
    ).toStrictEqual(['界', '\u001B[32m界\u001B[0m']);
  });
});
