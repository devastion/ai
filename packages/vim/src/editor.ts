import { CustomEditor } from '@earendil-works/pi-coding-agent';
import type {
  KeybindingsManager,
  Theme,
} from '@earendil-works/pi-coding-agent';
import {
  decodePrintableKey,
  matchesKey,
  visibleWidth,
} from '@earendil-works/pi-tui';
import type { EditorTheme, TUI } from '@earendil-works/pi-tui';
import { VimEngine } from './engine.ts';
import type { Buffer, Mode } from './engine.ts';
import type { Span } from './objects.ts';

const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const BAR_CURSOR = '\u001b[6 q';
const BLOCK_CURSOR = '\u001b[2 q';
export const DEFAULT_CURSOR = '\u001b[0 q';
const LABEL_COLORS = {
  insert: 'muted',
  normal: 'accent',
  visual: 'warning',
  'visual-line': 'warning',
} as const satisfies Record<Mode, string>;
const SPECIAL_KEYS = [
  ['escape', '<Esc>'],
  ['enter', '<CR>'],
  ['backspace', '<BS>'],
  ['ctrl+r', '<C-r>'],
  ['left', '<Left>'],
  ['right', '<Right>'],
  ['up', '<Up>'],
  ['down', '<Down>'],
] as const;

export interface VimEditorHost {
  theme: () => Theme;
  cursorShape: () => boolean;
}

interface LayoutLine {
  text: string;
  hasCursor: boolean;
  cursorPos?: number;
}

interface EditorState {
  lines: Array<string>;
  cursorLine: number;
  cursorCol: number;
}

interface EditorInternals {
  state: EditorState;
  layoutText(width: number): Array<LayoutLine>;
}

function hasInternals(
  value: CustomEditor,
): value is CustomEditor & EditorInternals {
  return 'state' in value && 'layoutText' in value;
}

function internals(editor: CustomEditor): EditorInternals {
  if (!hasInternals(editor)) {
    throw new Error('vim: the editor no longer has state and layoutText');
  }
  return editor;
}

function toKey(data: string): string | undefined {
  for (const [id, key] of SPECIAL_KEYS) {
    if (matchesKey(data, id)) {
      return key;
    }
  }
  const printable = decodePrintableKey(data);
  if (printable !== undefined) {
    return printable;
  }
  return /^[^\p{Cc}]$/u.test(data) ? data : undefined;
}

function offsetOf(state: EditorState): number {
  let offset = state.cursorCol;
  for (let line = 0; line < state.cursorLine; line += 1) {
    offset += (state.lines[line]?.length ?? 0) + 1;
  }
  return offset;
}

export class VimEditor extends CustomEditor {
  private readonly engine = new VimEngine();
  private readonly host: VimEditorHost;
  private readonly appKeybindings: KeybindingsManager;
  private readonly terminal: TUI['terminal'];
  private pasting = false;
  private pasteSnapshot: Buffer | undefined;
  private shownCursor: string | undefined;

  constructor(
    tui: TUI,
    theme: EditorTheme,
    keybindings: KeybindingsManager,
    host: VimEditorHost,
  ) {
    super(tui, theme, keybindings);
    this.host = host;
    this.appKeybindings = keybindings;
    this.terminal = tui.terminal;
    const layoutText = internals(this).layoutText.bind(this);
    internals(this).layoutText = (width) =>
      this.withSelection(layoutText(width));
    this.syncCursorShape();
  }

  private get editorState(): EditorState {
    return internals(this).state;
  }

  override handleInput(data: string): void {
    if (this.forwardsPaste(data)) {
      super.handleInput(data);
      this.finishPaste();
    } else if (this.engine.mode === 'insert') {
      this.handleInsertInput(data);
    } else {
      this.handleCommandInput(data);
    }
    this.syncCursorShape();
  }

  private forwardsPaste(data: string): boolean {
    if (data.includes(PASTE_START)) {
      this.pasting = !data.includes(PASTE_END);
      if (this.engine.mode !== 'insert') {
        this.engine.cancel();
        this.engine.mode = 'normal';
        this.pasteSnapshot = this.read();
      }
      return true;
    }
    if (this.pasting) {
      this.pasting = !data.includes(PASTE_END);
      return true;
    }
    return false;
  }

  private finishPaste(): void {
    if (this.pasting || this.pasteSnapshot === undefined) {
      return;
    }
    this.engine.record(this.pasteSnapshot, this.read());
    this.pasteSnapshot = undefined;
  }

  private handleInsertInput(data: string): void {
    if (matchesKey(data, 'escape') && !this.isShowingAutocomplete()) {
      const buf = this.read();
      this.engine.leaveInsert(buf);
      this.write(buf, buf.text);
      return;
    }
    this.engine.beginTyping(this.read());
    super.handleInput(data);
    if (this.getText() === '') {
      this.engine.reset();
    }
  }

  private handleCommandInput(data: string): void {
    if (this.onExtensionShortcut?.(data) || this.isApplicationKey(data)) {
      this.engine.cancel();
      super.handleInput(data);
      return;
    }
    const key = toKey(data);
    if (key === undefined) {
      return;
    }
    if (this.isHistoryEdge(key)) {
      super.handleInput(data);
      return;
    }
    const buf = this.read();
    const before = buf.text;
    if (this.engine.handle(key, buf) === 'passthrough') {
      super.handleInput(data);
      if (key === '<CR>') {
        this.engine.reset();
      }
      return;
    }
    this.write(buf, before);
  }

  private isApplicationKey(data: string): boolean {
    if (this.appKeybindings.matches(data, 'app.clipboard.pasteImage')) {
      return true;
    }
    if (this.appKeybindings.matches(data, 'app.exit')) {
      return this.getText() === '';
    }
    for (const action of this.actionHandlers.keys()) {
      if (
        action !== 'app.interrupt' &&
        this.appKeybindings.matches(data, action)
      ) {
        return true;
      }
    }
    return false;
  }

  private isHistoryEdge(key: string): boolean {
    if (this.engine.mode !== 'normal' || !this.engine.idle) {
      return false;
    }
    return (
      (key === '<Up>' && this.editorState.cursorLine === 0) ||
      (key === '<Down>' &&
        this.editorState.cursorLine === this.editorState.lines.length - 1)
    );
  }

  private read(): Buffer {
    return {
      text: this.editorState.lines.join('\n'),
      cursor: offsetOf(this.editorState),
    };
  }

  private write(buf: Buffer, before: string): void {
    if (buf.text !== before) {
      this.setText(buf.text);
    }
    const lines = buf.text.split('\n');
    let remaining = buf.cursor;
    let line = 0;
    while (line < lines.length - 1 && remaining > (lines[line]?.length ?? 0)) {
      remaining -= (lines[line]?.length ?? 0) + 1;
      line += 1;
    }
    this.editorState.cursorLine = line;
    this.editorState.cursorCol = Math.max(0, remaining);
  }

  private syncCursorShape(): void {
    const wanted = this.host.cursorShape()
      ? this.engine.mode === 'insert'
        ? BAR_CURSOR
        : BLOCK_CURSOR
      : DEFAULT_CURSOR;
    if (wanted !== this.shownCursor) {
      this.shownCursor = wanted;
      this.terminal.write(wanted);
    }
  }

  protected override renderBottomBorder(
    width: number,
    hiddenLineCount: number,
  ): string {
    const border = super.renderBottomBorder(width, hiddenLineCount);
    const label = ` ${this.engine.label} `;
    const labelWidth = visibleWidth(label);
    if (hiddenLineCount > 0 || width < labelWidth + 4) {
      return border;
    }
    const theme = this.host.theme();
    const painted = theme.fg(LABEL_COLORS[this.engine.mode], theme.bold(label));
    return (
      this.borderColor('─'.repeat(width - labelWidth - 2)) +
      painted +
      this.borderColor('──')
    );
  }

  private withSelection(layout: Array<LayoutLine>): Array<LayoutLine> {
    const buf = this.read();
    const selection = this.engine.selection(buf.text, buf.cursor);
    return selection ? this.highlight(layout, selection) : layout;
  }

  private highlight(
    layout: Array<LayoutLine>,
    selection: Span,
  ): Array<LayoutLine> {
    const marker = this.host.theme().bg('selectedBg', '\u0000');
    const [open = '', close = ''] = marker.split('\u0000');
    const pieces = this.pieceStarts(layout);
    if (pieces === undefined) {
      return layout;
    }
    return layout.map((entry, index) => {
      const piece = pieces[index];
      if (piece === undefined) {
        return entry;
      }
      const from = Math.max(selection.start - piece.lineOffset, piece.start);
      const to = Math.min(
        selection.end - piece.lineOffset,
        piece.start + entry.text.length,
      );
      if (to <= from) {
        return entry;
      }
      const inside = from - piece.start;
      const outside = to - piece.start;
      const text =
        entry.text.slice(0, inside) +
        open +
        entry.text.slice(inside, outside) +
        close +
        entry.text.slice(outside);
      if (entry.cursorPos === undefined) {
        return { ...entry, text };
      }
      const shift =
        (entry.cursorPos >= inside ? open.length : 0) +
        (entry.cursorPos >= outside ? close.length : 0);
      return { ...entry, text, cursorPos: entry.cursorPos + shift };
    });
  }

  private pieceStarts(
    layout: Array<LayoutLine>,
  ): Array<{ lineOffset: number; start: number }> | undefined {
    const pieces: Array<{ lineOffset: number; start: number }> = [];
    let lineOffset = 0;
    let next = 0;
    for (const line of this.editorState.lines) {
      const whole = layout[next];
      if (whole === undefined) {
        return undefined;
      }
      if (whole.text === line || line === '') {
        pieces.push({ lineOffset, start: 0 });
        next += 1;
      } else {
        let position = 0;
        while (position < line.length && line.slice(position).trim() !== '') {
          const entry = layout[next];
          const found =
            entry === undefined ? -1 : line.indexOf(entry.text, position);
          if (entry === undefined || found === -1) {
            return undefined;
          }
          pieces.push({ lineOffset, start: found });
          position = found + entry.text.length;
          next += 1;
        }
      }
      lineOffset += line.length + 1;
    }
    return next === layout.length ? pieces : undefined;
  }
}
