import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { truncateToWidth } from '@earendil-works/pi-tui';

import { widget } from './format.ts';
import type { TodoState } from './state.ts';

const ANIMATION_INTERVAL_MS = 250;
const MS_PER_SECOND = 1000;

type Snapshot = { state: TodoState; generation: number };
type TodoUi = {
  reveal: () => void;
  advance: () => void;
  snapshot: (state: TodoState) => Snapshot;
  isCurrent: (snapshot: Snapshot, state: TodoState) => boolean;
  shutdown: (ctx: ExtensionContext | undefined) => void;
  // oxlint-disable-next-line eslint/max-params -- mirrors the lifecycle call
  publish: (
    ctx: ExtensionContext,
    state: TodoState,
    enabled: boolean,
    widgetLines: number,
    hideAfterDoneSec: number,
  ) => void;
};
export function createTodoUi(): TodoUi {
  let hidden = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  function clearTimer(): void {
    if (timer) {
      clearTimeout(timer);
    }
    timer = undefined;
  }
  return {
    reveal(): void {
      hidden = false;
    },
    advance(): void {
      generation += 1;
    },
    snapshot(state: TodoState): Snapshot {
      return { state, generation };
    },
    isCurrent(snapshot: { state: TodoState; generation: number }, state: TodoState): boolean {
      return snapshot.state === state && snapshot.generation === generation;
    },
    shutdown(ctx: ExtensionContext | undefined): void {
      generation += 1;
      clearTimer();
      ctx?.ui.setWidget('todo', undefined);
    },
    // oxlint-disable-next-line eslint/complexity, eslint/max-params -- UI rendering shares one lifecycle
    publish(
      ctx: ExtensionContext,
      state: TodoState,
      enabled: boolean,
      widgetLines: number,
      hideAfterDoneSec: number,
    ): void {
      clearTimer();
      const done = state.items.filter((item) => item.status === 'done').length;
      const open = state.items.filter(
        (item) => item.status !== 'done' && item.status !== 'cancelled',
      );
      ctx.ui.setStatus(
        'todo',
        open.length > 0 ? `☑ ${String(done)}/${String(state.items.length)}` : undefined,
      );
      if (enabled && !hidden && state.items.length > 0 && ctx.mode === 'tui') {
        const snapshot = state;
        ctx.ui.setWidget('todo', (tui, theme) => {
          const frames = ['◐', '◓', '◑', '◒'];
          let frame = 0;
          const ticker = snapshot.items.some((item) => item.status === 'in_progress')
            ? setInterval(() => {
                frame = (frame + 1) % frames.length;
                tui.requestRender();
              }, ANIMATION_INTERVAL_MS)
            : undefined;
          return {
            render: (width) =>
              widget(snapshot, widgetLines, frames[frame] ?? '◐', (tone, text) =>
                theme.fg(tone, text),
              ).map((text) => truncateToWidth(text, width)),
            invalidate: () => {
              /* No cached rendering. */
            },
            dispose: () => {
              if (ticker) {
                clearInterval(ticker);
              }
            },
          };
        });
      } else {
        ctx.ui.setWidget(
          'todo',
          enabled && !hidden && state.items.length > 0
            ? widget(state, widgetLines, '◐', (_tone, text) => text)
            : undefined,
        );
      }
      if (open.length === 0 && state.items.length > 0 && !hidden) {
        timer = setTimeout(() => {
          hidden = true;
          ctx.ui.setWidget('todo', undefined);
        }, hideAfterDoneSec * MS_PER_SECOND);
      }
    },
  };
}
