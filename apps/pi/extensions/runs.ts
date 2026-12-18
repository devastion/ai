import { drainSubagents } from '@devastion/shared/events';
import {
  attachSessionTelemetry,
  RunTimeline,
} from '@devastion/telemetry/session';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { formatDuration as duration } from '../lib/text.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { frame, frameRows, innerWidth } from '../lib/ui/frame.ts';
import { inspectText } from '../lib/ui/index.ts';
import { hintText } from '../lib/ui/key-hints.ts';
import { ListCursor, listRows } from '../lib/ui/list.ts';
import { overlay, overlaySizes } from '../lib/ui/overlay.ts';
import { statusMark } from '../lib/ui/style.ts';
import { toast } from '../lib/ui/toast.ts';
import { glyphs } from '../lib/ui/tokens.ts';

export default function runs(pi: ExtensionAPI): void {
  let timeline: RunTimeline | undefined;
  let close: (() => void) | undefined;
  pi.on('session_start', (_event, ctx) => {
    close?.();
    timeline = new RunTimeline();
    close = attachSessionTelemetry(pi, ctx.sessionManager, { timeline });
  });
  pi.on('session_shutdown', async () => {
    await drainSubagents(pi.events);
    close?.();
    close = undefined;
    timeline = undefined;
  });
  pi.registerCommand('runs', {
    description: 'Inspect the current session’s recent execution timeline',
    async handler(_args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/runs requires TUI or RPC.\n');
        return;
      }
      if (!timeline) {
        toast(ctx, 'No local run timeline is available.', 'info');
        return;
      }
      const summary = `Capture since ${new Date(timeline.since).toLocaleTimeString()} · ${timeline.active.size} running · ${timeline.recent.length} recent · ${timeline.dropped} discarded`;
      if (ctx.mode !== 'tui') {
        toast(ctx, summary, 'info');
        return;
      }
      const current = timeline;
      const runs = () =>
        [...current.active]
          .map(({ operation, started }) => ({
            operation: displayLabel(operation),
            elapsed: performance.now() - started,
            outcome: 'running',
          }))
          .concat(
            current.recent.toReversed().map((run) => ({
              ...run,
              operation: displayLabel(run.operation),
            })),
          );
      const cursor = new ListCursor();
      let page = 1;
      await overlay<void>(
        ctx,
        { size: overlaySizes.viewer, fallback: undefined },
        ({ theme, keys, rows: room, redraw }, done) => {
          const timer = setInterval(redraw, 1000);
          return {
            capturesViewportInput: true,
            render(width) {
              const g = glyphs();
              const rows = runs();
              page = Math.max(1, room() - frameRows);
              cursor.clamp(rows.length, page);
              const { selected, offset } = cursor;
              return frame(
                theme,
                width,
                listRows(theme, innerWidth(width), {
                  items: rows.map(({ operation, elapsed, outcome }) => ({
                    mark: statusMark(
                      theme,
                      outcome === 'running'
                        ? 'running'
                        : outcome === 'ok'
                          ? 'done'
                          : 'failed',
                    ),
                    label: operation,
                    description: `${duration(elapsed)} ${g.dot} ${outcome.replace('_', ' ')}`,
                  })),
                  selected,
                  offset,
                  rows: page,
                  empty: 'No operations observed yet.',
                }),
                {
                  title: 'Runs',
                  badge: [
                    `${current.active.size} running`,
                    `${current.recent.length} recent`,
                    `${current.dropped} discarded`,
                  ].join(` ${g.dot} `),
                  footer: (space) =>
                    hintText(
                      keys,
                      [
                        {
                          binding: ['tui.select.up', 'tui.select.down'],
                          action: 'select',
                        },
                        {
                          binding: 'tui.select.confirm',
                          action: 'details',
                          priority: 2,
                        },
                        {
                          binding: 'tui.select.cancel',
                          action: 'close',
                          priority: 2,
                        },
                      ],
                      space,
                      theme,
                    ),
                  scroll: {
                    first: 0,
                    rows: page,
                    offset,
                    total: rows.length,
                  },
                },
              );
            },
            invalidate() {},
            handleInput(data) {
              if (keys.matches(data, 'tui.select.cancel')) {
                done();
                return;
              }
              const rows = runs();
              if (
                !cursor.navigate(keys, data, rows.length, page) &&
                keys.matches(data, 'tui.select.confirm')
              ) {
                const run = rows[cursor.selected];
                if (run) {
                  void inspectText(
                    ctx,
                    run.operation,
                    `Status: ${run.outcome.replace('_', ' ')}\nDuration: ${duration(run.elapsed)}`,
                  );
                }
              }
              redraw();
            },
            dispose() {
              clearInterval(timer);
            },
          };
        },
      );
    },
  });
}
