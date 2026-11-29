/* oxlint-disable eslint/require-await, typescript/require-await, typescript/explicit-module-boundary-types, typescript/strict-void-return, unicorn/no-useless-undefined, typescript/explicit-function-return-type, eslint/func-style, vitest/require-mock-type-parameters -- test doubles are partial, mutable fakes of pi and its TUI */
import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { ExtensionContext, KeybindingsManager } from '@earendil-works/pi-coding-agent';
import { KeybindingsManager as TuiKeybindings, TUI_KEYBINDINGS } from '@earendil-works/pi-tui';
import type { EditorTheme, TUI } from '@earendil-works/pi-tui';
import { vi } from 'vitest';

import type { Clipboard } from '../src/clipboard.ts';
import { VimEditor } from '../src/editor.ts';
import type { VimEditorDeps, VimTheme } from '../src/editor.ts';
import { loadWordWrapLine, setCursor } from '../src/internals.ts';
import type { EditorInternals } from '../src/internals.ts';

/** pi-tui's manager has the shape the editor needs; the extra app bindings are not used. */
export function testKeybindings(): KeybindingsManager {
  const base = new TuiKeybindings(TUI_KEYBINDINGS);
  // The app-level `app.interrupt` binding (Esc) lives in pi-coding-agent's manager, not pi-tui's.
  const matches = (data: string, id: string): boolean =>
    id === 'app.interrupt' ? data === '\u001B' : base.matches(data, id as never);
  return { matches } as unknown as KeybindingsManager;
}

function identity(text: string): string {
  return text;
}

export const editorTheme: EditorTheme = {
  borderColor: identity,
  selectList: {
    selectedPrefix: identity,
    selectedText: identity,
    description: identity,
    scrollInfo: identity,
    noMatch: identity,
  },
};

/** A theme that wraps every token in a visible marker. */
export const ansiTheme: VimTheme = {
  fg: (_token, text) => `\u001B[31m${text}\u001B[39m`,
  bold: (text) => text,
  italic: (text) => text,
};

export const markerTheme: VimTheme = {
  fg: (token, text) => `<${token}>${text}</>`,
  bold: (text) => `<b>${text}</b>`,
  italic: (text) => `<i>${text}</i>`,
};

export function stubTui() {
  const writes: string[] = [];
  const hardware = { shown: false };
  const tui = {
    terminal: {
      rows: 24,
      columns: 80,
      write: (data: string) => {
        writes.push(data);
      },
    },
    requestRender: vi.fn(),
    getShowHardwareCursor: () => hardware.shown,
    setShowHardwareCursor: (value: boolean) => {
      hardware.shown = value;
    },
  };
  return { tui: tui as unknown as TUI, writes, hardware };
}

export const quietClipboard: Clipboard = {
  read: async () => undefined,
  write: async () => true,
};

export async function makeEditor(overrides: Partial<VimEditorDeps> = {}) {
  const wrapLine = await loadWordWrapLine();
  if (!wrapLine) {
    throw new Error('wordWrapLine missing');
  }
  const { tui, writes, hardware } = stubTui();
  const deps: VimEditorDeps = {
    getTheme: () => markerTheme,
    wrapLine,
    clipboard: quietClipboard,
    isGuardOff: () => false,
    onFailure: vi.fn(),
    onHighlightError: vi.fn(),
    ...overrides,
  };
  const editor = new VimEditor(tui, editorTheme, testKeybindings(), deps);
  const internals = editor as unknown as EditorInternals;
  return {
    editor,
    deps,
    writes,
    hardware,
    tui,
    /** Sets the buffer (Insert mode) and the cursor. */
    load(text: string, line: number, col: number): void {
      editor.setText(text);
      setCursor(internals, line, col);
    },
    keys(sequence: string): void {
      for (const key of sequence) {
        editor.handleInput(key);
      }
    },
  };
}

export type FakeCtx = ReturnType<typeof createFakeCtx>;

export function createFakeCtx(mode = 'tui') {
  const { tui, writes } = stubTui();
  const notifications: Array<{ message: string; type: string | undefined }> = [];
  const factories: Array<((tui: TUI, theme: EditorTheme, kb: KeybindingsManager) => unknown) | undefined> = [];
  const ctx = {
    mode,
    ui: {
      theme: markerTheme,
      notify: (message: string, type?: string) => {
        notifications.push({ message, type });
      },
      setEditorComponent: (factory: (typeof factories)[number]) => {
        factories.push(factory);
      },
    },
  } as unknown as ExtensionContext;
  return {
    ctx,
    tui,
    writes,
    notifications,
    factories,
    /** The last factory passed to `setEditorComponent`, or `undefined` when removed. */
    current: () => factories.at(-1),
    build() {
      const factory = factories.at(-1);
      if (!factory) {
        throw new Error('no editor factory installed');
      }
      return factory(tui, editorTheme, testKeybindings());
    },
  };
}

export function createFakePi() {
  return createFakePiCore();
}
