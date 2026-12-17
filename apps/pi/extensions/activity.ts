import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { subagentFinished, subagentStarted } from '../lib/events.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { frame, innerWidth } from '../lib/ui/frame.ts';
import { fit, spread } from '../lib/ui/layout.ts';
import { hud } from '../lib/ui/overlay.ts';
import { statusMark, styles } from '../lib/ui/style.ts';
import { glyphs } from '../lib/ui/tokens.ts';

const mostTasks = 4;

const lingerMs = 1800;

const minimumColumns = 84;

const elapsedCells = 6;

export default function activity(pi: ExtensionAPI): void {
  const active = new Map<string, { name: string; started: number }>();
  let failures = 0;
  let lingering = false;
  let close: (() => void) | undefined;
  let refresh: (() => void) | undefined;
  let lingerTimer: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;

  function stopTimers() {
    clearTimeout(lingerTimer);
    clearInterval(tick);
    lingerTimer = undefined;
    tick = undefined;
  }

  function update() {
    stopTimers();
    lingering = false;
    if (active.size) {
      tick = setInterval(() => refresh?.(), 1000);
      tick.unref();
    } else if (!failures) {
      lingering = true;
      lingerTimer = setTimeout(() => {
        lingering = false;
        refresh?.();
      }, lingerMs);
      lingerTimer.unref();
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
    active.set(event.id, {
      name: displayLabel(event.name),
      started: Date.now(),
    });
    failures = 0;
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
    active.delete(event.id);
    if (event.outcome === 'error') {
      failures++;
    }
    update();
  });

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }
    close?.();
    active.clear();
    failures = 0;
    lingering = false;
    const closeHud = hud(
      ctx,
      {
        width: 42,
        height: 50,
        anchor: 'top-right',
        visible: (columns) =>
          columns >= minimumColumns &&
          (active.size > 0 || failures > 0 || lingering),
        closed() {
          refresh = undefined;
        },
      },
      ({ theme, redraw }) => {
        refresh = redraw;
        return {
          render(width) {
            if (!active.size && !failures && !lingering) {
              return [];
            }
            const g = glyphs();
            const s = styles(theme);
            const inner = innerWidth(width);
            const entries = [...active.values()];
            const rows = entries
              .slice(0, mostTasks)
              .map(({ name, started }) =>
                spread(
                  `${statusMark(theme, 'running')} ${fit(name, inner - elapsedCells)}`,
                  s.meta(`${((Date.now() - started) / 1000).toFixed(0)}s`),
                  inner,
                ),
              );
            if (entries.length > mostTasks) {
              rows.push(s.meta(`+${entries.length - mostTasks} more`));
            }
            if (failures) {
              rows.push(
                s.tone(
                  'error',
                  `${g.cross} ${failures} task${failures === 1 ? '' : 's'} failed`,
                ),
              );
            }
            if (!rows.length) {
              rows.push(`${statusMark(theme, 'done')} All tasks finished`);
            }
            return frame(theme, width, rows, {
              title: 'Activity',
              badge: entries.length ? `${entries.length} running` : '',
              footer: s.meta('/runs for details'),
            });
          },
          invalidate() {},
        };
      },
    );
    close = () => {
      stopTimers();
      closeHud();
      active.clear();
      failures = 0;
      lingering = false;
    };
  });
  pi.on('session_shutdown', () => {
    close?.();
    close = undefined;
  });
}
