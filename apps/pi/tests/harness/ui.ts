import { initTheme } from '@earendil-works/pi-coding-agent';
import type { Theme } from '@earendil-works/pi-coding-agent';
import {
  KeybindingsManager,
  stripTerminalSequences,
  TUI_KEYBINDINGS,
  TuiMainScreen,
  visibleWidth,
} from '@earendil-works/pi-tui';

import { samples } from '../../lib/ui/gallery.ts';
import type { Sample } from '../../lib/ui/gallery.ts';

export { samples };
export { graphemeLength } from '../../lib/ui/multiline-input.ts';
export { glyphs, withGlyphs } from '../../lib/ui/tokens.ts';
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
const terminal = {
  start() {},
  stop() {},
  async drainInput() {},
  write() {},
  columns: 80,
  rows: 24,
  kittyProtocolActive: false,
  moveBy() {},
  hideCursor() {},
  showCursor() {},
  clearLine() {},
  clearFromCursor() {},
  clearScreen() {},
  setTitle() {},
  setProgress() {},
  setProgramStatus() {},
};

export { keys, theme };
export { sliceCells } from '../../lib/ui/layout.ts';
export { Picker } from '../../lib/ui/picker.ts';
export { occurrences } from '../../lib/ui/search.ts';
export { table } from '../../lib/ui/table.ts';
export { taskRows } from '../../lib/ui/task-rows.ts';

export const title = ({ name, state }: Sample) => `${name} / ${state}`;

export function build(sample: Sample, rows = 24) {
  let closed = false;
  terminal.rows = rows;
  const tui = new TuiMainScreen(terminal);
  tui.requestRender = () => undefined;
  const component = sample.build({
    theme,
    keys,
    tui,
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
