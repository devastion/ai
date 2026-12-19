import { drainSubagents } from '@devastion/shared/events';
import {
  attachSessionTelemetry,
  RunTimeline,
} from '@devastion/telemetry/session';
import type { RunTokens } from '@devastion/telemetry/tracing';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { formatDuration as duration } from '../lib/text.ts';
import { displayLabel } from '../lib/ui/display-label.ts';
import { frame, frameRows, innerWidth } from '../lib/ui/frame.ts';
import { hintText } from '../lib/ui/key-hints.ts';
import { keyValueRows } from '../lib/ui/key-value.ts';
import { overlay, overlaySizes } from '../lib/ui/overlay.ts';
import { outcomeText, runColumns } from '../lib/ui/run-rows.ts';
import { styles } from '../lib/ui/style.ts';
import { table } from '../lib/ui/table.ts';
import { toast } from '../lib/ui/toast.ts';
import { glyphs } from '../lib/ui/tokens.ts';
import { ListCursor } from '../lib/ui/wrapped-list.ts';

interface Run {
  // Identifies one run across redraws, while it moves from active to recent.
  key: string;
  operation: string;
  elapsed: number;
  outcome: string;
  tokens: RunTokens | undefined;
}

const tokenCount = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function tokenText(tokens: RunTokens | undefined, dot: string): string {
  if (!tokens) {
    return '';
  }
  const parts: ReadonlyArray<readonly [string, number | undefined]> = [
    ['in', tokens.input],
    ['out', tokens.output],
    ['cache read', tokens.cache_read],
    ['cache write', tokens.cache_write],
  ];
  return parts
    .flatMap(([label, value]) =>
      value === undefined ? [] : [`${label} ${tokenCount.format(value)}`],
    )
    .join(` ${dot} `);
}

function details(ctx: ExtensionContext, run: Run): Promise<void> {
  return overlay<void>(
    ctx,
    { size: overlaySizes.dialog, fallback: undefined },
    ({ theme, keys }, done) => ({
      capturesViewportInput: true,
      render(width) {
        const tokens = tokenText(run.tokens, glyphs().dot);
        return frame(
          theme,
          width,
          keyValueRows(theme, innerWidth(width), [
            { key: 'status', value: outcomeText(theme, run.outcome) },
            { key: 'duration', value: duration(run.elapsed) },
            ...(tokens ? [{ key: 'tokens', value: tokens }] : []),
          ]),
          {
            title: run.operation,
            footer: (room) =>
              hintText(
                keys,
                [{ binding: 'tui.select.cancel', action: 'close' }],
                room,
                theme,
              ),
          },
        );
      },
      invalidate() {},
      handleInput(data) {
        if (keys.matches(data, 'tui.select.cancel')) {
          done();
        }
      },
    }),
  );
}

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
      const runs = (): Array<Run> => [
        ...[...current.active].map(({ operation, started }): Run => ({
          key: `${operation}@${started}`,
          operation: displayLabel(operation),
          elapsed: performance.now() - started,
          outcome: 'running',
          tokens: undefined,
        })),
        ...current.recent.toReversed().map((run): Run => ({
          key: `${run.operation}@${run.started}`,
          operation: displayLabel(run.operation),
          elapsed: run.elapsed,
          outcome: run.outcome,
          tokens: run.tokens,
        })),
      ];
      const cursor = new ListCursor();
      // Runs move from active to recent while the view is open, which shifts their indexes; the highlighted run is tracked by key instead.
      let selectedKey: string | undefined;
      const follow = (rows: ReadonlyArray<Run>) => {
        selectedKey = rows[cursor.selected]?.key;
      };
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
              const s = styles(theme);
              const now = Date.now();
              const rows = runs();
              const kept = rows.findIndex(({ key }) => key === selectedKey);
              if (kept >= 0) {
                cursor.selected = kept;
              }
              page = Math.max(1, room() - frameRows - 1);
              cursor.clamp(rows.length, page);
              follow(rows);
              const { selected, offset } = cursor;
              return frame(
                theme,
                width,
                table(
                  theme,
                  innerWidth(width),
                  runColumns,
                  rows
                    .slice(offset, offset + page)
                    .map(({ operation, elapsed, outcome }, index) => [
                      offset + index === selected
                        ? s.accent(operation)
                        : operation,
                      outcomeText(theme, outcome, now),
                      duration(elapsed),
                    ]),
                  {
                    selected: selected - offset,
                    empty: 'No operations observed yet.',
                  },
                ),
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
                    first: 1,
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
                  void details(ctx, run);
                }
              } else {
                follow(rows);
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
