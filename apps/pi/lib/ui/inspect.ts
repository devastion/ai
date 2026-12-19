import type {
  ExtensionContext,
  KeybindingsManager,
} from '@earendil-works/pi-coding-agent';
import type { SelectItem } from '@earendil-works/pi-tui';

import { overlay, overlaySizes } from './overlay.ts';
import { Picker } from './picker.ts';
import type { PickerMemory } from './picker.ts';
import { TextViewer } from './text-viewer.ts';
import type { TextFormat } from './text-viewer.ts';

export function inspectText(
  ctx: ExtensionContext,
  title: string,
  text: string | ((keybindings: KeybindingsManager) => string),
  format: TextFormat = 'plain',
  options: { size?: typeof overlaySizes.viewer } = {},
) {
  return overlay<void>(
    ctx,
    { size: options.size ?? overlaySizes.viewer, fallback: undefined },
    ({ theme, keys, rows, redraw }, done) => {
      const content = typeof text === 'string' ? text : text(keys);
      return new TextViewer({
        title,

        text:
          format === 'diff'
            ? content.replaceAll(/\p{Bidi_Control}/gu, '�')
            : content.replaceAll(/[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' '),
        format,
        height: rows,
        theme,
        keybindings: keys,
        requestRender: redraw,
        done,
      });
    },
  );
}

export async function* inspectChoices(
  ctx: ExtensionContext,
  title: string,
  items: ReadonlyArray<SelectItem>,
  signal?: AbortSignal,
) {
  // The filter and row survive a round trip through the text view, so closing the text returns to the same place.
  const memory: PickerMemory = { query: '', selected: 0 };
  while (!signal?.aborted) {
    const value = await inspectPick(ctx, title, items, { memory, signal });
    if (value === undefined || signal?.aborted) {
      return;
    }
    yield value;
  }
}

export function inspectPick(
  ctx: ExtensionContext,
  title: string,
  items: ReadonlyArray<SelectItem>,
  {
    match,
    memory,
    signal,
  }: {
    match?: 'substring' | 'fuzzy';
    memory?: PickerMemory;
    signal?: AbortSignal;
  } = {},
) {
  return overlay<string | undefined>(
    ctx,
    { size: overlaySizes.picker, fallback: undefined, signal },
    ({ theme, keys, rows, redraw }, done) =>
      new Picker({
        title,
        items,
        match,
        memory,
        keybindings: keys,
        theme,
        height: rows,
        requestRender: redraw,
        done,
      }),
  );
}
