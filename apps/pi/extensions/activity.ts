import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { subagentFinished, subagentStarted } from '../lib/events.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { frame, innerWidth } from '../lib/ui/frame.ts';
import { hud } from '../lib/ui/overlay.ts';
import { styles } from '../lib/ui/style.ts';
import { taskRows } from '../lib/ui/task-rows.ts';
import type { TaskRow } from '../lib/ui/task-rows.ts';

const lingerMs = 1800;

const minimumColumns = 84;

export default function activity(pi: ExtensionAPI): void {
  const tasks = new Map<string, TaskRow>();
  let close: (() => void) | undefined;
  let refresh: (() => void) | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;

  // Failed rows stay until the next start; other finished rows linger briefly.
  function lingers({ finished, status }: TaskRow): boolean {
    return finished !== undefined && status !== 'failed';
  }

  function shown(now: number): Array<TaskRow> {
    return [...tasks.values()].filter(
      (task) => !lingers(task) || now < (task.finished ?? 0) + lingerMs,
    );
  }

  function stopTimers() {
    clearTimeout(expiryTimer);
    clearInterval(tick);
    expiryTimer = undefined;
    tick = undefined;
  }

  function update() {
    stopTimers();
    const now = Date.now();
    for (const [id, task] of tasks) {
      if (lingers(task) && now >= (task.finished ?? 0) + lingerMs) {
        tasks.delete(id);
      }
    }
    if ([...tasks.values()].some(({ status }) => status === 'running')) {
      tick = setInterval(() => refresh?.(), 1000);
      tick.unref();
    }
    const deadlines = [...tasks.values()].flatMap((task) =>
      lingers(task) ? [(task.finished ?? 0) + lingerMs] : [],
    );
    if (deadlines.length) {
      expiryTimer = setTimeout(
        update,
        Math.max(0, Math.min(...deadlines) - now),
      );
      expiryTimer.unref();
    }
    refresh?.();
  }

  pi.events.on(subagentStarted, (value) => {
    if (!value || typeof value !== 'object') {
      return;
    }
    const event = value as { id?: unknown; name?: unknown };
    if (typeof event.id !== 'string' || typeof event.name !== 'string') {
      return;
    }
    for (const [id, task] of tasks) {
      if (task.status === 'failed') {
        tasks.delete(id);
      }
    }
    tasks.set(event.id, {
      name: displayLabel(event.name),
      started: Date.now(),
      status: 'running',
    });
    update();
  });
  pi.events.on(subagentFinished, (value) => {
    if (!value || typeof value !== 'object') {
      return;
    }
    const event = value as { id?: unknown; outcome?: unknown };
    if (typeof event.id !== 'string') {
      return;
    }
    const task = tasks.get(event.id);
    if (!task || task.status !== 'running') {
      return;
    }
    task.finished = Date.now();
    task.status =
      event.outcome === 'error'
        ? 'failed'
        : event.outcome === 'cancelled'
          ? 'cancelled'
          : 'done';
    update();
  });

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }
    close?.();
    stopTimers();
    tasks.clear();
    const closeHud = hud(
      ctx,
      {
        width: 42,
        height: 50,
        anchor: 'top-right',
        visible: (columns) =>
          columns >= minimumColumns && shown(Date.now()).length > 0,
        closed() {
          refresh = undefined;
        },
      },
      ({ theme, redraw }) => {
        refresh = redraw;
        return {
          render(width) {
            const now = Date.now();
            const visible = shown(now);
            if (!visible.length) {
              return [];
            }
            const running = visible.filter(
              ({ status }) => status === 'running',
            ).length;
            return frame(
              theme,
              width,
              taskRows(theme, innerWidth(width), visible, now),
              {
                title: 'Activity',
                badge: running ? `${running} running` : '',
                footer: styles(theme).meta('/runs for details'),
              },
            );
          },
          invalidate() {},
        };
      },
    );
    close = () => {
      stopTimers();
      closeHud();
      tasks.clear();
    };
  });
  pi.on('session_shutdown', () => {
    close?.();
    close = undefined;
  });
}
