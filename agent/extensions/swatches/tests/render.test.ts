import { getMarkdownTheme, initTheme } from '@earendil-works/pi-coding-agent';
import { Markdown, stripTerminalSequences } from '@earendil-works/pi-tui';
import { beforeAll, describe, expect, it } from 'vitest';

import { findColors } from '../src/detect.ts';
import { paint } from '../src/paint.ts';

const WIDTH = 80;
const SWATCH = '\u001B[48;2;255;136;0m\u001B[38;2;0;0;0m#ff8800\u001B[39;49m';

function render(markdown: string): string {
  const painted = paint(markdown, findColors(markdown));
  return new Markdown(painted, 0, 0, getMarkdownTheme()).render(WIDTH).join('\n');
}

describe('pi Markdown renderer', () => {
  beforeAll(() => {
    initTheme('dark');
  });

  it.each([
    ['prose', 'colour #ff8800 here'],
    ['inline code', 'colour `#ff8800` here'],
    ['fence without language', '```\ncolor: #ff8800;\n```'],
    ['fence with unknown language', '```nosuchlang\ncolor: #ff8800;\n```'],
    ['fence with css', '```css\na { color: #ff8800; }\n```'],
    ['fence with js', '```js\nconst c = "#ff8800";\n```'],
  ])('%s', (_name, markdown) => {
    const out = render(markdown);

    expect(out).toContain(SWATCH);
    expect(stripTerminalSequences(out)).toContain('#ff8800');
  });
});
