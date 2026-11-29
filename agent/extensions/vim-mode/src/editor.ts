/* oxlint-disable max-nested-calls, class-methods-use-this, no-magic-numbers, no-array-for-each, explicit-member-accessibility, prefer-await-to-then, no-inline-comments, no-useless-return, complexity, max-lines -- input routing is a flat dispatch, and pi's editor and TUI are mutable platform types */
import { CustomEditor } from '@earendil-works/pi-coding-agent';
import type { KeybindingsManager } from '@earendil-works/pi-coding-agent';
import { decodeKittyPrintable, matchesKey, visibleWidth } from '@earendil-works/pi-tui';
import type { EditorTheme, TUI } from '@earendil-works/pi-tui';

import { registerFromClipboard } from './clipboard.ts';
import type { Clipboard } from './clipboard.ts';
import { clampNormal, insertAt, moveCursor, operate, paste } from './core.ts';
import type { Doc, EditResult, Pos, Register } from './core.ts';
import { paintRows } from './highlight.ts';
import type { HighlightTheme, HighlightToken, RowSlice } from './highlight.ts';
import {
  getBuffer,
  getCursor,
  getLastWidth,
  getRenderedVisibleLineCount,
  getScrollOffset,
  hasInternals,
  setBuffer,
  setCursor,
  undo,
} from './internals.ts';
import type { EditorInternals, WordWrap } from './internals.ts';
import { INITIAL_STATE, feed, pendingDisplay } from './normal.ts';
import type { NormalState, Step } from './normal.ts';

export type VimTheme = {
  fg: (token: HighlightToken | 'error', text: string) => string;
  bold: (text: string) => string;
  italic: (text: string) => string;
};

export type VimEditorDeps = {
  getTheme: () => VimTheme;
  wrapLine: WordWrap;
  clipboard: Clipboard;
  /** True while the guard extension is off. Shown on the top border. */
  isGuardOff: () => boolean;
  /** Called when the editor throws. The caller turns vi mode off. */
  onFailure: (error: unknown) => void;
  /** Called once when highlighting throws. Rendering continues without colours. */
  onHighlightError: (error: unknown) => void;
};

type Mode = 'normal' | 'insert';

type RedoEntry = {
  readonly text: string;
  readonly cursor: Pos;
  /** Text right after the undo. The entry is stale when the buffer differs from it. */
  readonly base: string;
};

// Cursor shape escape codes (DECSCUSR): steady block, bar, and the terminal's own default.
const CURSOR_BLOCK = '\u001B[2 q';
const CURSOR_BAR = '\u001B[6 q';
const CURSOR_RESET = '\u001B[0 q';
const ARROW_UP = '\u001B[A';
const ARROW_DOWN = '\u001B[B';

export class VimEditor extends CustomEditor {
  private mode: Mode = 'insert';
  private normalState: NormalState = INITIAL_STATE;
  private register: Register | undefined;
  private clipboardText: string | undefined;
  private redoStack: RedoEntry[] = [];
  private failed = false;
  private disposed = false;
  private highlightOff = false;
  private readonly deps: VimEditorDeps;
  private readonly hardwareCursorBefore: boolean;

  constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, deps: VimEditorDeps) {
    super(tui, theme, keybindings);
    this.deps = deps;
    this.hardwareCursorBefore = tui.getShowHardwareCursor();
    this.applyCursorShape();
    this.refreshClipboard();
  }

  get currentMode(): Mode {
    return this.mode;
  }

  /** Repaint, e.g. after the guard state changed. */
  refresh(): void {
    this.tui.requestRender();
  }

  /** Restore terminal cursor settings when vi mode is turned off. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.tui.setShowHardwareCursor(this.hardwareCursorBefore);
    this.tui.terminal.write(CURSOR_RESET);
  }

  private internals(): EditorInternals {
    if (!hasInternals(this)) {
      throw new Error('pi editor internals changed');
    }
    return this;
  }

  /** Read the system clipboard off the key path. Normal-mode paste uses the cached value. */
  private refreshClipboard(): void {
    void this.deps.clipboard.read().then((clip) => {
      if (!this.disposed) {
        this.clipboardText = clip;
      }
      return clip;
    });
  }

  private applyCursorShape(): void {
    // The bar is the terminal's own cursor. The block is pi's drawn cursor.
    this.tui.setShowHardwareCursor(this.mode === 'insert' ? true : this.hardwareCursorBefore);
    this.tui.terminal.write(this.mode === 'insert' ? CURSOR_BAR : CURSOR_BLOCK);
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.normalState = INITIAL_STATE;
    this.applyCursorShape();
    if (mode === 'normal') {
      this.refreshClipboard();
    }
    this.tui.requestRender();
  }

  private doc(): Doc {
    const ed = this.internals();
    return { lines: getBuffer(ed), cursor: getCursor(ed) };
  }

  private placeCursor(pos: Pos): void {
    setCursor(this.internals(), pos.line, pos.col);
    this.tui.requestRender();
  }

  private clamp(): void {
    const { lines, cursor } = this.doc();
    this.placeCursor(clampNormal(lines, cursor));
  }

  private apply(edit: EditResult): void {
    const ed = this.internals();
    if (edit.lines.join('\n') !== getBuffer(ed).join('\n')) {
      setBuffer(ed, edit.lines, edit.cursor);
      this.redoStack = [];
    }
    this.placeCursor(edit.cursor);
    if (edit.register) {
      this.setRegister(edit.register);
    }
    if (edit.insert === true) {
      this.setMode('insert');
    }
  }

  private setRegister(reg: Register): void {
    this.register = reg;
    // Line-wise content is stored with a trailing newline.
    const text = reg.linewise ? `${reg.text}\n` : reg.text;
    this.clipboardText = text;
    void this.deps.clipboard.write(text);
  }

  private undoStep(): void {
    const before = { text: this.getText(), cursor: getCursor(this.internals()) };
    undo(this.internals());
    const after = this.getText();
    if (after !== before.text) {
      this.redoStack.push({ ...before, base: after });
    }
    this.clamp();
  }

  private redoStep(): void {
    const entry = this.redoStack.pop();
    if (!entry || entry.base !== this.getText()) {
      this.redoStack = [];
      return;
    }
    const keep = this.redoStack;
    setBuffer(this.internals(), entry.text.split('\n'), entry.cursor);
    this.redoStack = keep;
    this.clamp();
  }

  private run(step: Step, data: string): void {
    switch (step.kind) {
      case 'pending':
      case 'cancel': {
        return;
      }
      case 'passthrough': {
        super.handleInput(data);
        this.clamp();
        return;
      }
      case 'undo': {
        this.undoStep();
        return;
      }
      case 'redo': {
        this.redoStep();
        return;
      }
      case 'motion': {
        this.runMotion(step.motion, step.count);
        return;
      }
      case 'operate': {
        const edit = operate(step.op, step.target, this.doc(), step.count);
        if (edit) {
          this.apply(edit);
        }
        return;
      }
      case 'insert': {
        this.apply(insertAt(this.doc(), step.at));
        this.setMode('insert');
        return;
      }
      case 'paste': {
        const reg = registerFromClipboard(this.clipboardText, this.register);
        if (reg) {
          this.apply(paste(this.doc(), reg, step.before, step.count));
        }
        return;
      }
      default: {
        return;
      }
    }
  }

  private runMotion(key: Parameters<typeof moveCursor>[1], count: number | undefined): void {
    if (key === 'j' || key === 'k') {
      // Visual-line movement and history at the edges are pi's own arrow handling.
      const seq = key === 'k' ? ARROW_UP : ARROW_DOWN;
      for (let i = 0; i < (count ?? 1); i++) {
        super.handleInput(seq);
      }
      this.clamp();
      return;
    }
    const pos = moveCursor(this.doc(), key, count);
    if (pos) {
      this.placeCursor(pos);
    }
  }

  override handleInput(data: string): void {
    if (this.failed) {
      super.handleInput(data);
      return;
    }
    try {
      this.handleVimInput(data);
    } catch (error) {
      this.failed = true;
      this.deps.onFailure(error);
    }
  }

  private handleVimInput(data: string): void {
    if (matchesKey(data, 'escape')) {
      this.handleEscape(data);
      return;
    }
    if (this.mode === 'insert') {
      const before = this.getText();
      super.handleInput(data);
      if (this.getText() !== before) {
        this.redoStack = [];
      }
      return;
    }
    const key = matchesKey(data, 'ctrl+r')
      ? 'ctrl+r'
      : (decodeKittyPrintable(data) ?? (data.length === 1 && data >= ' ' ? data : undefined));
    if (key === undefined) {
      // Enter submits. Arrows and app keys keep working. Keep the cursor on a character.
      super.handleInput(data);
      this.clamp();
      return;
    }
    const { state, step } = feed(this.normalState, key);
    this.normalState = state;
    this.run(step, data);
    this.tui.requestRender();
  }

  private handleEscape(data: string): void {
    if (this.mode === 'insert') {
      const { line, col } = getCursor(this.internals());
      this.setMode('normal');
      this.placeCursor(
        clampNormal(getBuffer(this.internals()), { line, col: Math.max(0, col - 1) }),
      );
    } else if (pendingDisplay(this.normalState) === '') {
      super.handleInput(data); // aborts the agent when it runs
    } else {
      this.normalState = INITIAL_STATE;
      this.tui.requestRender();
    }
  }

  private statusLabel(): string {
    if (this.mode === 'insert') {
      return ' INSERT ';
    }
    const pending = pendingDisplay(this.normalState);
    return ` NORMAL${pending === '' ? '' : ` ${pending}`} `;
  }

  /** Replaces the right-hand end of a border row. Leaves the row alone when it cannot fit. */
  private withLabel(
    row: string,
    label: string,
    width: number,
    paint?: (text: string) => string,
  ): string {
    const keep = Math.max(0, width - visibleWidth(label) - 1);
    let seen = 0;
    let cut = row.length;
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '─' && ++seen > keep) {
        cut = i;
        break;
      }
    }
    const out = `${row.slice(0, cut)}${paint ? paint(label) : label}─`;
    return visibleWidth(out) === width ? out : row;
  }

  protected override renderTopBorder(width: number, hiddenLineCount: number): string {
    const row = super.renderTopBorder(width, hiddenLineCount);
    if (this.failed || !this.deps.isGuardOff()) {
      return row;
    }
    try {
      const theme = this.deps.getTheme();
      return this.withLabel(row, ' GUARD OFF ', width, (t) => theme.fg('error', t));
    } catch {
      return row;
    }
  }

  protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
    const row = super.renderBottomBorder(width, hiddenLineCount);
    if (this.failed) {
      return row;
    }
    try {
      return this.withLabel(row, this.statusLabel(), width);
    } catch {
      return row;
    }
  }

  override render(width: number): string[] {
    const rows = super.render(width);
    if (this.failed || this.highlightOff) {
      return rows;
    }
    try {
      return this.highlight(rows, width);
    } catch (error) {
      // Report once: render runs on every frame and would flood the notification area.
      this.highlightOff = true;
      try {
        this.deps.onHighlightError(error);
      } catch {
        // Reporting is best effort; the plain rows are still valid.
      }
      return rows;
    }
  }

  private highlight(rows: string[], width: number): string[] {
    const ed = this.internals();
    const buffer = getBuffer(ed);
    const layoutWidth = Math.max(1, getLastWidth(ed));
    const paddingX = Math.min(this.getPaddingX(), Math.max(0, Math.floor((width - 1) / 2)));
    const visual: RowSlice[] = [];
    buffer.forEach((text, line) => {
      for (const chunk of this.deps.wrapLine(text, layoutWidth)) {
        visual.push({ line, start: chunk.startIndex, text: chunk.text });
      }
    });
    const offset = getScrollOffset(ed);
    const shown = getRenderedVisibleLineCount(ed);
    const slices: Array<RowSlice | undefined> = rows.map((_row, index) =>
      index >= 1 && index <= shown ? visual[offset + index - 1] : undefined,
    );
    const theme: HighlightTheme = this.deps.getTheme();
    return paintRows(rows, slices, buffer, paddingX, theme);
  }
}
