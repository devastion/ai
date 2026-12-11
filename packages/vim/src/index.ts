import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { DEFAULT_CURSOR, VimEditor } from './editor.ts';

export default function extension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  let installed = false;

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui' || !ctx.hasUI) {
      return;
    }
    installed = true;
    ctx.ui.setEditorComponent(
      (tui, theme, keybindings) =>
        new VimEditor(tui, theme, keybindings, {
          theme: () => ctx.ui.theme,
          cursorShape: () => config.get().cursorShape,
        }),
    );
  });

  pi.on('session_shutdown', () => {
    if (installed) {
      installed = false;
      process.stdout.write(DEFAULT_CURSOR);
    }
  });
}
