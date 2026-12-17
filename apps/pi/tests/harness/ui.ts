import { initTheme } from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  KeybindingsManager,
  stripTerminalSequences,
  TUI_KEYBINDINGS,
  visibleWidth,
} from '@earendil-works/pi-tui';

import { samples } from '../../lib/ui/gallery.ts';
import type { Sample } from '../../lib/ui/gallery.ts';

export { samples };
export type { Sample };

initTheme('dark', false);

export const glyphSets = ['nerd', 'unicode', 'ascii'] as const;

const sgr = (open: string, close: number) => (text: string) =>
  `\u001b[${open}m${text}\u001b[${close}m`;
const foreground = sgr('38;5;141', 39);
const background = sgr('48;5;236', 49);
const bold = sgr('1', 22);

const styling = {
  fg: (_token, text) => foreground(text),
  bg: (_token, text) => background(text),
  bold,
  italic: sgr('3', 23),
  underline: sgr('4', 24),
  inverse: sgr('7', 27),
  strikethrough: sgr('9', 29),
  style: (text, options) =>
    (options.bold ? bold : foreground)(
      options.bg === undefined ? text : background(text),
    ),
} satisfies Pick<
  Theme,
  | 'fg'
  | 'bg'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'inverse'
  | 'strikethrough'
  | 'style'
>;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const theme = styling as Theme;
const keys = new KeybindingsManager(TUI_KEYBINDINGS);

export const title = ({ name, state }: Sample) => `${name} / ${state}`;

export function build(sample: Sample, rows = 24) {
  let closed = false;
  const component = sample.build({
    theme,
    keys,
    rows: () => rows,
    redraw() {},
    done() {
      closed = true;
    },
  });
  return { component, closed: () => closed };
}

export function plain(lines: ReadonlyArray<string>) {
  return lines.map((line) => stripTerminalSequences(line).trimEnd());
}

export function problems(lines: ReadonlyArray<string>, width: number) {
  const found: Array<string> = [];
  for (const [index, line] of lines.entries()) {
    const cells = visibleWidth(line);
    if (cells > width) {
      found.push(`line ${index + 1} is ${cells} cells wide in ${width}`);
    }
    // oxlint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/u.test(stripTerminalSequences(line))) {
      found.push(`line ${index + 1} holds a control character`);
    }
  }
  return found;
}
