import { drainSubagents } from '@devastion/shared/events';
import type { TelemetryStore } from '@devastion/telemetry/store';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { formatDuration as duration } from '../lib/text.ts';
import { inspectText } from '../lib/ui/index.ts';
import { toast } from '../lib/ui/toast.ts';

const windowMs = 30 * 86_400_000;

export default function analyticsExtension(pi: ExtensionAPI) {
  let close: (() => void) | undefined;
  let store: TelemetryStore | undefined;
  pi.registerCommand('stats', {
    description:
      'Show local telemetry; use /stats cache [30d] for observed cache usage',
    async handler(args, ctx) {
      const command = args.trim();
      const show = async (title: string, lines: ReadonlyArray<string>) => {
        const text = lines.join('\n');
        if (ctx.hasUI) {
          await inspectText(ctx, title, text);
        } else {
          process.stdout.write(`${text}\n`);
        }
      };
      if (
        command &&
        ![
          'cache',
          'cache 30d',
          'friction',
          'friction 30d',
          'friction audit',
        ].includes(command)
      ) {
        toast(
          ctx,
          'Usage: /stats [cache [30d]|friction [30d|audit]]',
          'warning',
        );
        return;
      }
      if (command && !ctx.isProjectTrusted()) {
        toast(ctx, 'Aggregate reports require a trusted project.', 'warning');
        return;
      }
      if (!store) {
        toast(ctx, 'Local telemetry storage is unavailable.', 'warning');
        return;
      }
      try {
        if (command.startsWith('cache')) {
          const since = command.endsWith('30d') ? Date.now() - windowMs : 0;
          const usage = store.cacheUsage(ctx.cwd, since);
          const promptTokens = usage.input + usage.cacheRead + usage.cacheWrite;
          const share =
            promptTokens > 0
              ? `${((usage.cacheRead / promptTokens) * 100).toFixed(1)}%`
              : 'N/A';
          const lines = [
            `Observed model traffic${since ? ' · last 30d' : ''}`,
            `Requests with token usage: ${usage.requests}`,
            `Cached tokens read: ${usage.cacheRead}`,
            `Uncached input tokens: ${usage.input}`,
            `Cache write tokens: ${usage.cacheWrite}`,
            `Cached share of input + cache read/write: ${share}`,
            '',
            'Provider-reported usage only; not guaranteed savings or agent-only cache efficiency.',
          ];
          await show('Prompt cache usage', lines);
          return;
        }
        if (command.startsWith('friction')) {
          const since = Date.now() - windowMs;
          let lines: Array<string>;
          if (command === 'friction audit') {
            const current = store.failureCategories(ctx.cwd, since);
            const previous = store.failureCategories(
              ctx.cwd,
              since - windowMs,
              since,
            );
            const categories = new Set(
              [...current, ...previous].map((row) => row.category),
            );
            lines = [
              'Tool error categories · current 30d vs previous 30d',
              'Category · current · previous · change',
              ...[...categories].map((category) => {
                const now =
                  current.find((row) => row.category === category)?.count ?? 0;
                const before =
                  previous.find((row) => row.category === category)?.count ?? 0;
                return `${category} · ${now} · ${before} · ${now - before >= 0 ? '+' : ''}${now - before}`;
              }),
              '',
              'Counts are tool errors, not proof of retries. Older rows may be uncategorized.',
            ];
          } else {
            const rows = store.friction(
              ctx.cwd,
              command === 'friction 30d' ? since : undefined,
            );
            lines = [
              'Local operation friction (counts only; errors may include unrelated failures)',
              'Operation · outcome · count',
              ...rows.map(
                (row) => `${row.operation} · ${row.outcome} · ${row.count}`,
              ),
              '',
              'Repeated failures indicate friction, not necessarily retries.',
            ];
          }
          await show('Local friction', lines);
          return;
        }
        const summary = store.summary();
        const lines = [
          `Recorded operations: ${summary.count}`,
          `Estimated/provider-reported cost: $${summary.cost.toFixed(4)}`,
          `Tokens: ${summary.input} input · ${summary.output} output · ${summary.cacheRead} cache read · ${summary.cacheWrite} cache write`,
          `Observed duration: ${duration(summary.durationMs)}`,
          '',
          'Recent operations:',
          ...store.recent().map((run) => {
            const label =
              run.label ?? run.model ?? run.provider ?? run.operation;
            const cost = run.cost === null ? '' : ` · $${run.cost.toFixed(4)}`;
            return `${new Date(run.timestamp).toLocaleString()} · ${label} · ${duration(run.durationMs)} · ${run.outcome}${cost}`;
          }),
        ];
        await show('Pi telemetry statistics', lines);
      } catch {
        toast(ctx, 'Could not read local telemetry statistics.', 'warning');
      }
    },
  });
  pi.on('session_start', async (_event, ctx) => {
    close?.();
    store?.close();
    store = undefined;
    const { attachSessionTelemetry } =
      await import('@devastion/telemetry/session');
    try {
      const { storeEnabled, TelemetryStore } =
        await import('@devastion/telemetry/store');
      if (storeEnabled()) {
        store = new TelemetryStore();
        close = attachSessionTelemetry(pi, ctx.sessionManager, {
          store,
          session: ctx.sessionManager,
        });
      }
    } catch {
      store = undefined;
    }
    try {
      const { flushTelemetry, initializeTelemetry } =
        await import('@devastion/telemetry/sdk');
      const exporter = await initializeTelemetry();
      if (exporter) {
        const detach = attachSessionTelemetry(pi, ctx.sessionManager, {
          exporter,
        });
        const off = pi.on('session_shutdown', async ({ reason }) => {
          if (reason === 'quit') {
            await drainSubagents(pi.events);
            await flushTelemetry();
          }
        });
        const previousClose = close;
        close = () => {
          off();
          detach();
          previousClose?.();
        };
      }
    } catch {
      // Telemetry is optional; a failed setup must not block the session.
    }
    pi.on('session_shutdown', async () => {
      await drainSubagents(pi.events);
      close?.();
      close = undefined;
      store?.close();
      store = undefined;
    });
  });
}
