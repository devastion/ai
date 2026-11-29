/* oxlint-disable vitest/prefer-to-be, vitest/prefer-to-be-truthy -- boolean results and stubs read better as plain assertions here */
import { visibleWidth } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { highlightSpans, paintRow, paintRows, stripSequences } from '../src/highlight.ts';
import type { HighlightTheme } from '../src/highlight.ts';

const theme: HighlightTheme = {
  fg: (token, text) => `<${token}>${text}</${token}>`,
  bold: (text) => `<b>${text}</b>`,
  italic: (text) => `<i>${text}</i>`,
};

const CURSOR = '\u001B_pi:c\u0007\u001B[7ml\u001B[0m';

function paintLine(buffer: string[], index: number): string {
  const line = buffer[index] ?? '';
  return paintRows([line], [{ line: index, start: 0, text: line }], buffer, 0, theme)[0] ?? '';
}

describe('highlight', () => {
  it('colours a heading whole, without bold inside (case 43)', () => {
    expect(paintLine(['# Title **x**'], 0)).toBe('<mdHeading># Title **x**</mdHeading>');
  });

  it('colours fences, keywords, numbers and comments (case 44)', () => {
    const buffer = ['```ts', 'const x = 1 // c', '```'];
    expect(paintLine(buffer, 0)).toBe('<mdCodeBlockBorder>```ts</mdCodeBlockBorder>');
    expect(paintLine(buffer, 1)).toBe(
      '<syntaxKeyword>const</syntaxKeyword><mdCodeBlock> x = </mdCodeBlock>' +
        '<syntaxNumber>1</syntaxNumber><mdCodeBlock> </mdCodeBlock><syntaxComment>// c</syntaxComment>',
    );
    expect(paintLine(buffer, 2)).toBe('<mdCodeBlockBorder>```</mdCodeBlockBorder>');
  });

  it('keeps unknown languages plain (case 45)', () => {
    const buffer = ['```zig', 'const x = 1;', '```'];
    expect(paintLine(buffer, 1)).toBe('<mdCodeBlock>const x = 1;</mdCodeBlock>');
  });

  it('leaves a row alone when its text differs from the buffer slice (case 46)', () => {
    const row = ' # Title ';
    expect(paintRow(row, 0, 0, '# Title', highlightSpans(['# Title'])[0] ?? [], theme)).toBe(row);
    expect(paintRows([row], [{ line: 0, start: 0, text: '# Title' }], ['# Title'], 0, theme)).toStrictEqual([row]);
  });

  it('colours inline markup', () => {
    const [spans] = highlightSpans(['- a `c` [l](u) **b** *i* _j_ !{ls} \\!{no}']);
    const tones = (spans ?? []).map((span) => span.tone);
    expect(tones).toStrictEqual(['bullet', 'link', 'bold', 'italic', 'italic', 'code', 'command']);
  });

  it('colours quotes and ordered list bullets', () => {
    expect(paintLine(['> q'], 0)).toBe('<mdQuote>> q</mdQuote>');
    expect(paintLine(['1. item'], 0)).toBe('<mdListBullet>1.</mdListBullet> item');
  });

  it('carries fence state across lines and closes on ~~~', () => {
    const spans = highlightSpans(['~~~', 'x', '~~~', 'y']);
    expect(spans.map((line) => line[0]?.tone)).toStrictEqual(['fence', 'codeBlock', 'fence', undefined]);
  });

  it('keeps the visible width and the cursor sequences', () => {
    const buffer = ['# Title'];
    const row = ` # Tit${CURSOR}e   `;
    const spans = highlightSpans(buffer)[0] ?? [];
    const painted = paintRow(row, 1, 0, '# Title', spans, theme);
    expect(stripSequences(painted).replaceAll(/<\/?\w+>/gu, '')).toBe(' # Title   ');
    expect(painted).toContain('\u001B_pi:c\u0007\u001B[7m<mdHeading>l</mdHeading>\u001B[0m');
  });

  it('preserves width with real ANSI and a cursor at the end of the line', () => {
    const row = `\u001B_pi:c\u0007\u001B[7m \u001B[0m`;
    const painted = paintRow(`ab${row}`, 0, 0, 'ab', [{ start: 0, end: 2, tone: 'bold' }], {
      fg: (_token, text) => `\u001B[31m${text}\u001B[39m`,
      bold: (text) => `\u001B[1m${text}\u001B[22m`,
      italic: (text) => text,
    });
    expect(visibleWidth(painted)).toBe(visibleWidth(`ab${row}`));
    expect(painted.endsWith(row)).toStrictEqual(true);
  });

  it('lets a tokenizer failure surface to the caller', () => {
    const broken: HighlightTheme = {
      ...theme,
      fg: () => {
        throw new Error('boom');
      },
    };
    expect(
      () => paintLine(['# x'], 0) && paintRows(['# x'], [{ line: 0, start: 0, text: '# x' }], ['# x'], 0, broken),
    ).toThrow('boom');
  });
});
