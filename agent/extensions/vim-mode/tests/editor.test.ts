/* oxlint-disable eslint/func-style, eslint/no-control-regex, eslint/require-await, typescript/require-await, typescript/strict-void-return, vitest/prefer-called-once, vitest/prefer-lowercase-title, vitest/prefer-to-be-falsy, vitest/prefer-to-be-truthy, vitest/require-mock-type-parameters, unicorn/no-useless-undefined -- routing cases read best as flat, self-contained tests with stubbed async I/O */
import { describe, expect, it, vi } from 'vitest';

import { getBuffer, getCursor } from '../src/internals.ts';
import type { EditorInternals } from '../src/internals.ts';
import { ansiTheme, makeEditor } from './fake-pi.ts';

const ESC = '\u001B';
const CTRL_R = '\u0012';
const strip = (text: string): string => text.replaceAll(/\u001B\[[0-9;]*[A-Za-z]/gu, '');
const bottom = (rows: readonly string[]): string => strip(rows.findLast((row) => row.includes('─')) ?? '');

describe('VimEditor routing', () => {
  it('starts in Insert with a bar cursor and shows INSERT (cases 48, 35)', async () => {
    const t = await makeEditor();
    expect(t.editor.currentMode).toBe('insert');
    expect(t.writes).toContain('\u001B[6 q');
    expect(t.hardware.shown).toBe(true);
    expect(bottom(t.editor.render(40))).toContain('INSERT');
  });

  it('Esc in Insert goes to Normal and moves one column left (case 35)', async () => {
    const t = await makeEditor();
    t.load('abc', 0, 2);
    t.editor.handleInput(ESC);
    expect(t.editor.currentMode).toBe('normal');
    expect(getCursor(t.editor as unknown as EditorInternals)).toStrictEqual({ line: 0, col: 1 });
    expect(bottom(t.editor.render(40))).toContain('NORMAL');
    expect(t.writes).toContain('\u001B[2 q');
  });

  it('Esc at column 0 does not move (case 36)', async () => {
    const t = await makeEditor();
    t.load('abc', 0, 0);
    t.editor.handleInput(ESC);
    expect(getCursor(t.editor as unknown as EditorInternals)).toStrictEqual({ line: 0, col: 0 });
  });

  it('shows pending keys and Esc cancels them (case 37)', async () => {
    const t = await makeEditor();
    t.load('abc', 0, 1);
    t.editor.handleInput(ESC);
    t.keys('2d');
    expect(bottom(t.editor.render(40))).toContain('NORMAL 2d');
    t.editor.handleInput(ESC);
    const label = bottom(t.editor.render(40));
    expect(label).toContain('NORMAL');
    expect(label).not.toContain('2d');
    expect(t.editor.getText()).toBe('abc');
  });

  it('passes Esc to pi when nothing is pending (case 38)', async () => {
    const t = await makeEditor();
    const onEscape = vi.fn();
    t.editor.onEscape = onEscape;
    t.load('abc', 0, 1);
    t.editor.handleInput(ESC);
    expect(onEscape).not.toHaveBeenCalled();
    t.editor.handleInput(ESC);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('cancels on an unknown key after an operator (case 39)', async () => {
    const t = await makeEditor();
    t.load('abc', 0, 1);
    t.editor.handleInput(ESC);
    t.keys('2dq');
    expect(t.editor.getText()).toBe('abc');
    expect(bottom(t.editor.render(40))).not.toContain('2d');
  });

  it('submits on Enter in Normal mode (case 40)', async () => {
    const t = await makeEditor();
    const onSubmit = vi.fn();
    t.editor.onSubmit = onSubmit;
    t.load('hi', 0, 1);
    t.editor.handleInput(ESC);
    t.editor.handleInput('\r');
    expect(onSubmit).toHaveBeenCalledWith('hi');
  });

  it('passes Up to pi and clamps the cursor (case 41)', async () => {
    const t = await makeEditor();
    t.load('ab\nc', 1, 1);
    t.editor.handleInput(ESC);
    t.editor.handleInput(`${ESC}[A`);
    const cursor = getCursor(t.editor as unknown as EditorInternals);
    expect(cursor.line).toBe(0);
    expect(cursor.col).toBeLessThanOrEqual(1);
  });

  it('shows GUARD OFF on the top border (case 42)', async () => {
    const t = await makeEditor({ isGuardOff: () => true, getTheme: () => ansiTheme });
    const rows = t.editor.render(40);
    expect(strip(rows[0] ?? '')).toContain('GUARD OFF');
  });

  it('edits, undoes and redoes through pi (cases 29, 30)', async () => {
    const t = await makeEditor();
    t.load('a\nb\nc', 1, 0);
    t.editor.handleInput(ESC);
    t.keys('dd');
    expect(t.editor.getText()).toBe('a\nc');
    t.keys('u');
    expect(t.editor.getText()).toBe('a\nb\nc');
    t.editor.handleInput(CTRL_R);
    expect(t.editor.getText()).toBe('a\nc');
  });

  it('clears redo after a new edit (case 31)', async () => {
    const t = await makeEditor();
    t.load('abc', 0, 0);
    t.editor.handleInput(ESC);
    t.keys('xu');
    expect(t.editor.getText()).toBe('abc');
    t.keys('ixy');
    t.editor.handleInput(ESC);
    const before = t.editor.getText();
    t.editor.handleInput(CTRL_R);
    expect(t.editor.getText()).toBe(before);
  });

  it('pastes from the internal register (cases 27, 28)', async () => {
    const t = await makeEditor();
    t.load('a\nb\nc', 1, 0);
    t.editor.handleInput(ESC);
    t.keys('yyp');
    expect(getBuffer(t.editor as unknown as EditorInternals)).toStrictEqual(['a', 'b', 'b', 'c']);
  });

  it('writes the register to the clipboard on every delete', async () => {
    const write = vi.fn(async () => true);
    const t = await makeEditor({ clipboard: { read: async () => undefined, write } });
    t.load('abc', 0, 0);
    t.editor.handleInput(ESC);
    t.keys('x');
    expect(write).toHaveBeenCalledWith('a');
  });

  it('paints highlighting without changing visible width (case 44)', async () => {
    const t = await makeEditor();
    t.load('# Title', 0, 0);
    const rows = t.editor.render(40);
    expect(rows.some((row) => row.includes('<mdHeading>'))).toBe(true);
  });

  it('reports a highlight failure once and then renders plain (case 47)', async () => {
    const onHighlightError = vi.fn();
    const t = await makeEditor({
      onHighlightError,
      getTheme: () => ({
        fg: () => {
          throw new Error('boom');
        },
        bold: (x) => x,
        italic: (x) => x,
      }),
    });
    t.load('# Title', 0, 0);
    t.editor.render(40);
    t.editor.render(40);
    expect(onHighlightError).toHaveBeenCalledTimes(1);
  });

  it('hands every key to pi after an exception (case 53)', async () => {
    const onFailure = vi.fn();
    const t = await makeEditor({ onFailure });
    const spy = vi.spyOn(t.editor, 'getText').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    t.editor.handleInput('a');
    expect(onFailure).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    t.editor.handleInput('b');
    expect(t.editor.getText()).toContain('b');
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('resets the cursor shape on dispose (case 55)', async () => {
    const t = await makeEditor();
    t.editor.dispose();
    expect(t.writes.at(-1)).toBe('\u001B[0 q');
    expect(t.hardware.shown).toBe(false);
  });
});
