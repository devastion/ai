import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';

import type { TodoState } from '../src/state.ts';
import { createTodoUi } from '../src/ui.ts';

describe('todo TUI lifecycle', () => {
  it('disposes animation intervals and cancels or runs the hide timer', () => {
    vi.useFakeTimers();
    try {
      let renders = 0;
      let component: { dispose: () => void } | undefined;
      let visible = false;
      const ctx = {
        mode: 'tui',
        ui: {
          setStatus: () => {
            /* UI boundary */
          },
          setWidget: (_key: string, value: unknown) => {
            component?.dispose();
            component = undefined;
            visible = typeof value === 'function';
            if (typeof value === 'function') {
              component = (
                value as (
                  tui: { requestRender: () => void },
                  theme: { fg: (_tone: string, text: string) => string },
                ) => { dispose: () => void }
              )(
                {
                  requestRender: () => {
                    renders += 1;
                  },
                },
                { fg: (_tone: string, text: string) => text },
              );
            }
          },
        },
      } as unknown as ExtensionContext;
      const ui = createTodoUi();
      const active: TodoState = {
        items: [{ id: 1, title: 'task', status: 'in_progress', source: 'agent' }],
        nextId: 2,
      };
      const done: TodoState = { ...active, items: [{ ...active.items[0]!, status: 'done' }] };
      ui.publish(ctx, active, true, 8, 1);
      vi.advanceTimersByTime(500);

      expect(renders).toBe(2);

      ui.publish(ctx, done, true, 8, 1);
      vi.advanceTimersByTime(500);

      expect(renders).toBe(2);

      ui.publish(ctx, active, true, 8, 1);
      vi.advanceTimersByTime(600);

      expect(visible).toStrictEqual(true);

      ui.publish(ctx, done, true, 8, 1);
      vi.advanceTimersByTime(1000);

      expect(visible).toStrictEqual(false);

      ui.reveal();
      ui.publish(ctx, done, true, 8, 1);
      ui.shutdown(ctx);

      expect(visible).toStrictEqual(false);

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
