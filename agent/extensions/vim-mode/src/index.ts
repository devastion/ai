/* oxlint-disable max-lines-per-function, func-style -- pi's extension API and context types are mutable platform types, and one activation function wires events, commands and the failure policy */
import { CustomEditor } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';

import { createClipboard, selectClipboardTools } from './clipboard.ts';
import { VimEditor } from './editor.ts';
import { GUARD_STATUS_EVENT, isGuardEnabled } from './events.ts';
import { checkInternals, loadWordWrapLine } from './internals.ts';

/*
 * Resolved VERIFY items (pi 1.7.0):
 * - Editor API: `ctx.ui.setEditorComponent(factory | undefined)`; the factory gets (tui, theme, keybindings).
 * - `pi.exec` has no stdin option, so clipboard.ts spawns the tools itself.
 * - Theme tokens: md* and syntax* tokens exist on `Theme` (theme-tokens.d.ts); see highlight.ts.
 * - Private pi-tui access: only internals.ts; the remaining fields are listed in the README.
 */

const WANTED_KEY = Symbol.for('pi.vim-mode.wanted');

// `wanted` lives on globalThis: `/reload` re-imports this module and `/new` starts a new session,
// and neither may turn vi mode back on after the user (or a failure) turned it off.
export function isWanted(): boolean {
  const value: unknown = Reflect.get(globalThis, WANTED_KEY);
  return typeof value === 'boolean' ? value : true;
}

export function setWanted(value: boolean): void {
  Reflect.set(globalThis, WANTED_KEY, value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createVimMode(pi: ExtensionAPI): void {
  let active: VimEditor | undefined;
  let guardOff = false;
  const clipboard = createClipboard(selectClipboardTools(process.platform, process.env));

  pi.events.on(GUARD_STATUS_EVENT, (payload) => {
    guardOff = isGuardEnabled(payload) === false;
    active?.refresh();
  });

  const remove = (ctx: ExtensionContext): void => {
    active?.dispose();
    active = undefined;
    ctx.ui.setEditorComponent(undefined);
  };

  const install = async (ctx: ExtensionContext): Promise<boolean> => {
    const wrapLine = await loadWordWrapLine();
    if (!wrapLine) {
      setWanted(false);
      ctx.ui.notify('vim-mode: pi-tui changed (wordWrapLine missing); vi mode off', 'warning');
      return false;
    }
    ctx.ui.setEditorComponent((tui, theme, keybindings) => {
      const editor = new VimEditor(tui, theme, keybindings, {
        getTheme: () => ctx.ui.theme,
        wrapLine,
        clipboard,
        isGuardOff: () => guardOff,
        // Deferred: this runs inside handleInput, and swapping the editor mid-keypress is unsafe.
        onFailure: (error) => {
          setWanted(false);
          queueMicrotask(() => {
            remove(ctx);
            ctx.ui.notify(
              `vim-mode: editor failed (${errorMessage(error)}); vi mode off. /vim to retry`,
              'warning',
            );
          });
        },
        onHighlightError: (error) => {
          ctx.ui.notify(
            `vim-mode: highlighting failed (${errorMessage(error)}); colours off`,
            'warning',
          );
        },
      });
      const check = checkInternals(editor);
      if (!check.ok) {
        editor.dispose();
        setWanted(false);
        ctx.ui.notify(
          `vim-mode: pi-tui changed (${check.missing.join(', ')}); vi mode off`,
          'warning',
        );
        return new CustomEditor(tui, theme, keybindings);
      }
      active = editor;
      return editor;
    });
    return true;
  };

  pi.on('session_start', async (_event, ctx) => {
    if (ctx.mode !== 'tui' || !isWanted()) {
      return;
    }
    await install(ctx);
  });

  pi.on('session_shutdown', (_event, ctx) => {
    if (ctx.mode === 'tui' && active) {
      remove(ctx);
    }
  });

  pi.registerCommand('vim', {
    description: 'Turn vi mode in the prompt editor on or off',
    handler: async (_args, ctx) => {
      if (ctx.mode !== 'tui') {
        return;
      }
      if (isWanted()) {
        setWanted(false);
        remove(ctx);
        ctx.ui.notify('Vi mode off', 'info');
        return;
      }
      setWanted(true);
      if (await install(ctx)) {
        ctx.ui.notify('Vi mode on (Esc for Normal mode)', 'info');
      }
    },
  });
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function vimMode(pi: ExtensionAPI): void {
  createVimMode(pi);
}
