/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi-tui components and the store are mutable platform objects */
import type { Component } from '@earendil-works/pi-tui';
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';

import { makePainter } from './colors.ts';
import type { ThemeLike } from './colors.ts';
import { buildLines } from './items.ts';
import { layout } from './layout.ts';
import type { Measure } from './layout.ts';
import type { Store } from './store.ts';

/** VERIFIED (pi-tui 1.7.0 `utils.d.ts`): `visibleWidth(str)` and `truncateToWidth(text, max, ellipsis)`. */
export const PI_TUI_MEASURE: Measure = {
  width: visibleWidth,
  truncate: (text, maxWidth, ellipsis) => truncateToWidth(text, maxWidth, ellipsis),
};

export type FooterInput = {
  readonly store: Store;
  readonly theme: ThemeLike;
  /** pi's footer data: `getExtensionStatuses()` is read at render time. */
  readonly statuses: () => ReadonlyMap<string, string>;
  readonly requestRender: () => void;
  readonly measure?: Measure;
  readonly now?: () => number;
};

/**
 * `render(width)` reads cached state only: no git, no files, no awaiting.
 * The store pings `requestRender` on every change.
 */
export function createFooter(input: FooterInput): Component & { dispose: () => void } {
  const paint = makePainter(input.theme);
  const measure = input.measure ?? PI_TUI_MEASURE;
  const now = input.now ?? Date.now;
  const unsubscribe = input.store.subscribe(input.requestRender);
  return {
    render: (width) =>
      layout(
        buildLines(
          { state: input.store.state, width, now: now(), statuses: input.statuses() },
          paint,
        ),
        width,
        measure,
      ),
    invalidate: () => {
      // Stateless: every render derives its lines from the store.
    },
    dispose: unsubscribe,
  };
}
