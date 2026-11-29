import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { getTerminalColorMode } from '@earendil-works/pi-tui';

import { findColors } from './detect.ts';
import type { ColorMatch } from './detect.ts';
import { paint } from './paint.ts';

export type Deps = {
  /** Whether the terminal shows 24-bit colour. */
  readonly isTrueColor: () => boolean;
  readonly locate: (text: string) => ColorMatch[];
};

export function defaultDeps(): Deps {
  // pi-tui checks COLORTERM, TERM, known terminals and the PI_TRUE_COLOR override.
  return { isTrueColor: () => getTerminalColorMode() === 'truecolor', locate: findColors };
}

/** Registers the display-only transformer. Exported with injectable deps for tests. */
export function createSwatches(pi: ExtensionAPI, deps: Deps): void {
  pi.registerMarkdownTransformer(
    (markdown) => {
      try {
        if (!deps.isTrueColor()) {
          return markdown;
        }
        return paint(markdown, deps.locate(markdown));
      } catch {
        // A display helper must never break rendering: show the original text.
        return markdown;
      }
    },
    { messageTypes: ['assistant'] },
  );
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function swatches(pi: ExtensionAPI): void {
  createSwatches(pi, defaultDeps());
}
