/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi-tui components and the store are mutable platform objects */
import type { Component } from '@earendil-works/pi-tui';
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';

import type { ThemeLike } from './colors.ts';
import { buildLines } from './layout.ts';
import type { Measure } from './layout.ts';
import type { Store } from './store.ts';

/**
 * VERIFIED (pi-tui 1.7.0 `utils.d.ts`): `visibleWidth(str)` and `truncateToWidth(text, max, ellipsis?, pad?)`.
 * VERIFIED (pi-coding-agent 1.7.0 `types.d.ts`): `setHeader(factory | undefined)`, the factory gets
 * `(tui, theme)` and returns a `Component` with optional `dispose()`; `tui.requestRender()` repaints.
 */
export const PI_TUI_MEASURE: Measure = {
  width: visibleWidth,
  truncate: (text, maxWidth) => truncateToWidth(text, maxWidth),
};

export type HeaderInput = {
  readonly store: Store;
  readonly theme: ThemeLike;
  readonly version: string | undefined;
  readonly requestRender: () => void;
};

/** `render(width)` reads cached state only. The store pings `requestRender` on every change. */
export function createHeader(input: HeaderInput): Component & { dispose: () => void } {
  const unsubscribe = input.store.subscribe(input.requestRender);
  return {
    render: (width) =>
      buildLines({ state: input.store.state, version: input.version }, width, {
        theme: input.theme,
        measure: PI_TUI_MEASURE,
      }),
    invalidate: () => {
      // Stateless: every render derives its lines from the store.
    },
    dispose: unsubscribe,
  };
}
