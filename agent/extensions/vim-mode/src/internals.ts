/* oxlint-disable no-param-reassign -- the setters write private editor fields; the check lists many of them */
// The only module that touches private fields of pi-tui's `Editor` or deep imports.
// Every item below was checked against @earendil-works/pi-tui 1.7.0 (dist/components/editor.js).
import type { TextChunk } from '@earendil-works/pi-tui/dist/components/editor.js';

export type WordWrap = (line: string, maxWidth: number) => TextChunk[];

export type EditorState = {
  lines: string[];
  cursorLine: number;
  cursorCol: number;
};

export type EditorInternals = {
  state: EditorState;
  scrollOffset: number;
  renderedVisibleLineCount: number;
  lastWidth: number;
  getText: () => string;
  setText: (text: string) => void;
  undo: () => void;
  handleInput: (data: string) => void;
};

export type InternalsCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly missing: string[] };

/**
 * `wordWrapLine` is exported from the module file only, not from the package index.
 * `undefined` when the deep import fails or the export is gone.
 */
export async function loadWordWrapLine(): Promise<WordWrap | undefined> {
  try {
    // VERIFIED pi-tui 1.7.0: dist/components/editor.js:82 `export function wordWrapLine(line, maxWidth, preSegmented)`;
    // package.json has no `exports` map, so the deep path resolves.
    const mod = await import('@earendil-works/pi-tui/dist/components/editor.js');
    return typeof mod.wordWrapLine === 'function' ? mod.wordWrapLine : undefined;
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isState(value: unknown): value is EditorState {
  return (
    isObject(value) &&
    Array.isArray(value['lines']) &&
    typeof value['cursorLine'] === 'number' &&
    typeof value['cursorCol'] === 'number'
  );
}

/** Lists every private field or method that is missing or has the wrong type. */
export function checkInternals(editor: unknown): InternalsCheck {
  if (!isObject(editor)) {
    return { ok: false, missing: ['editor'] };
  }
  const missing: string[] = [];
  // VERIFIED pi-tui 1.7.0: editor.js:~208 `state = {lines, cursorLine, cursorCol}`; `navigateHistory`
  // (editor.js:356) and `submitValue` replace the whole object, so callers must read it fresh.
  if (!isState(editor['state'])) {
    missing.push('state');
  }
  // VERIFIED pi-tui 1.7.0: editor.js:221 `scrollOffset = 0`, clamped in render() at :425.
  // VERIFIED pi-tui 1.7.0: editor.js:218 `renderedVisibleLineCount = 1`, set in render() at :428.
  // VERIFIED pi-tui 1.7.0: editor.js:217 `lastWidth = 80`, set in render() at :406 to the wrap width.
  for (const field of ['scrollOffset', 'renderedVisibleLineCount', 'lastWidth']) {
    if (typeof editor[field] !== 'number') {
      missing.push(field);
    }
  }
  // VERIFIED pi-tui 1.7.0: public methods in editor.d.ts. `setText` pushes an undo snapshot when
  // the text changes (editor.js:910), so no private `pushUndoSnapshot` call is needed: write the
  // buffer with `setText`, then fix up `state`. `preferredVisualCol` is deliberately not touched.
  // VERIFIED pi-tui 1.7.0: editor.js:1758 `undo()` is private but is the only way to pop pi's own
  // undo stack with an exact call; the keybinding route depends on user key config.
  for (const method of ['getText', 'setText', 'undo', 'handleInput']) {
    if (typeof editor[method] !== 'function') {
      missing.push(method);
    }
  }
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

/** Type guard form of `checkInternals`. */
export function hasInternals(editor: unknown): editor is EditorInternals {
  return checkInternals(editor).ok;
}

export function getBuffer(editor: EditorInternals): string[] {
  return [...editor.state.lines];
}

export function getCursor(editor: EditorInternals): { line: number; col: number } {
  return { line: editor.state.cursorLine, col: editor.state.cursorCol };
}

/** Writes through the fresh `editor.state`; never caches it. */
export function setCursor(editor: EditorInternals, line: number, col: number): void {
  editor.state.cursorLine = line;
  editor.state.cursorCol = col;
}

/**
 * Replaces the buffer and puts the cursor at `cursor`. `setText` takes the undo snapshot but moves
 * the cursor to the end and has no cursor argument, hence the direct write.
 */
export function setBuffer(
  editor: EditorInternals,
  lines: readonly string[],
  cursor: { line: number; col: number },
): void {
  const next = lines.length > 0 ? [...lines] : [''];
  editor.setText(next.join('\n'));
  editor.state.lines = next;
  setCursor(editor, cursor.line, cursor.col);
}

export function getScrollOffset(editor: EditorInternals): number {
  return editor.scrollOffset;
}

export function setScrollOffset(editor: EditorInternals, offset: number): void {
  editor.scrollOffset = offset;
}

export function getRenderedVisibleLineCount(editor: EditorInternals): number {
  return editor.renderedVisibleLineCount;
}

/** The wrap width of the last render. */
export function getLastWidth(editor: EditorInternals): number {
  return editor.lastWidth;
}

/** Pops pi's own undo stack. */
export function undo(editor: EditorInternals): void {
  editor.undo();
}
