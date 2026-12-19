import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import type { ChoiceResult } from './choice-dialog.ts';
import { ChoiceDialog } from './choice-dialog.ts';
import { displayLabel } from './display-label.ts';
import { overlay, overlaySizes } from './overlay.ts';

export interface ChooseOptions {
  multiple?: boolean;

  freeform?: boolean;
  signal?: AbortSignal;
}

export function choose(
  ctx: ExtensionContext,
  title: string,
  choices: ReadonlyArray<string>,
  { multiple = false, freeform = false, signal }: ChooseOptions = {},
): Promise<ChoiceResult> {
  return overlay<ChoiceResult>(
    ctx,
    {
      size: overlaySizes.dialog,
      fallback: { kind: 'cancel' },
      signal,
      blocked: { kind: 'question', message: displayLabel(title) },
    },
    ({ theme, keys, rows, redraw, tui }, done) =>
      new ChoiceDialog({
        title,
        choices,
        multiple,
        freeform,
        theme,
        keys,
        height: rows,
        done,
        redraw,
        tui,
      }),
  );
}
