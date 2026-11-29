/* oxlint-disable vitest/prefer-to-be, vitest/prefer-to-be-falsy, unicorn/no-useless-undefined -- boolean results and stubs read better as plain assertions here */
import { Editor } from '@earendil-works/pi-tui';
import type { EditorTheme, TUI } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { checkInternals, getBuffer, getCursor, hasInternals, loadWordWrapLine, setBuffer } from '../src/internals.ts';

function identity(text: string): string {
  return text;
}

function realEditor(): Editor {
  const tui = { terminal: { rows: 24, columns: 80 }, requestRender: () => undefined };
  const theme: EditorTheme = {
    borderColor: identity,
    selectList: {
      selectedPrefix: identity,
      selectedText: identity,
      description: identity,
      scrollInfo: identity,
      noMatch: identity,
    },
  };
  return new Editor(tui as unknown as TUI, theme);
}

describe('internals', () => {
  it('finds every private field on a real pi-tui Editor (case 54)', () => {
    expect(checkInternals(realEditor())).toStrictEqual({ ok: true });
  });

  it('names a missing field (case 52)', () => {
    const fake = {
      state: { lines: [''], cursorLine: 0, cursorCol: 0 },
      renderedVisibleLineCount: 1,
      lastWidth: 80,
      getText: () => '',
      setText: () => undefined,
      undo: () => undefined,
      handleInput: () => undefined,
    };
    const result = checkInternals(fake);
    expect(result.ok).toStrictEqual(false);
    expect(result.ok ? [] : result.missing).toContain('scrollOffset');
  });

  it('rejects a non-object', () => {
    expect(checkInternals(undefined)).toStrictEqual({ ok: false, missing: ['editor'] });
  });

  it('writes buffer and cursor, keeping an undo snapshot path through setText', () => {
    const editor = realEditor();
    editor.setText('abc');
    const internals: unknown = editor;
    if (!hasInternals(internals)) {
      throw new Error('internals missing');
    }
    setBuffer(internals, ['one', 'two'], { line: 1, col: 1 });
    expect(editor.getText()).toBe('one\ntwo');
    expect(editor.getCursor()).toStrictEqual({ line: 1, col: 1 });
    expect(getBuffer(internals)).toStrictEqual(['one', 'two']);
    expect(getCursor(internals)).toStrictEqual({ line: 1, col: 1 });
  });

  it('loads wordWrapLine from the deep import', async () => {
    const wrap = await loadWordWrapLine();
    expect(
      wrap?.('hello world', 5)
        .map((chunk) => chunk.text)
        .join(''),
    ).toBe('hello world');
  });
});
