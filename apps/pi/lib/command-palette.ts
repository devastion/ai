import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { displayLabel } from './ui/display-label.ts';
import { inspectText } from './ui/inspect.ts';
import { overlay, overlaySizes } from './ui/overlay.ts';
import { Palette } from './ui/palette.ts';
import type { Item, PaletteAction } from './ui/palette.ts';
import { toast } from './ui/toast.ts';

export async function openCommandPalette(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  source?: string,
) {
  if (ctx.mode !== 'tui') {
    toast(ctx, 'The command palette requires the interactive TUI.', 'warning');
    return;
  }
  const items = pi
    .getCommands()
    .filter((command) => !source || command.source === source)
    .map(({ name, source, description, sourceInfo }) => ({
      name: displayLabel(name),
      source,
      description: displayLabel(description ?? ''),
      path: displayLabel(sourceInfo.path),
      text: `${name} ${description ?? ''} ${source}`,
    }));
  const result = await overlay<{ action: PaletteAction; item?: Item }>(
    ctx,
    {
      size: { ...overlaySizes.picker, anchor: 'center' },
      fallback: { action: 'cancel' },
      focus: true,
    },
    ({ theme, keys, rows, redraw }, done) =>
      new Palette({
        items,
        keybindings: keys,
        theme,
        height: rows,
        requestRender: redraw,
        done,
      }),
  );
  if (!result.item || result.action === 'cancel') {
    return;
  }
  if (result.action === 'details') {
    await inspectText(
      ctx,
      `/${result.item.name}`,
      `${result.item.description}\n\nSource: ${result.item.source}\nPath: ${result.item.path}`,
    );
    return;
  }
  const value =
    result.item.source === 'skill'
      ? `/${result.item.name}`
      : `/${result.item.name} `;
  ctx.ui.pasteToEditor(value);
}
