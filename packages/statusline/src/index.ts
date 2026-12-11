import { defineExtensionConfig } from '@devastion/config/extension';
import { GIT_STATUS, isGitStatusEvent } from '@devastion/tools/git-events';
import type { GitStatusEvent } from '@devastion/tools/git-events';
import { DEFAULT_COMPACTION_SETTINGS } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { RepoTracker } from './git.ts';
import { ASCII, UNICODE } from './glyphs.ts';
import { statuslineRows } from './render.ts';
import type { TaskProgress, TurnTime } from './render.ts';
import { usageReader } from './usage.ts';

function thinkingShown(
  ctx: ExtensionContext,
  level: string,
): string | undefined {
  return ctx.model?.reasoning && level !== 'off' ? level : undefined;
}

const TICK_MS = 1000;
const MIN_COMPACT_AT = 10;
const FULL_PERCENT = 100;

function compactAt(
  ctx: ExtensionContext,
  settings: ReturnType<ExtensionAPI['getSettings']>['compaction'],
): number | undefined {
  const window = ctx.model?.contextWindow;
  if (!ctx.model || !window || settings?.enabled === false) {
    return undefined;
  }
  const reserve =
    settings?.modelOverrides?.[`${ctx.model.provider}/${ctx.model.id}`]
      ?.reserveTokens ??
    settings?.reserveTokens ??
    DEFAULT_COMPACTION_SETTINGS.reserveTokens;
  const percent = ((window - reserve) / window) * FULL_PERCENT;
  return Math.min(FULL_PERCENT, Math.max(MIN_COMPACT_AT, percent));
}

function taskOf(
  event: GitStatusEvent | undefined,
  root: string | undefined,
): TaskProgress | undefined {
  if (event === undefined || event.task === undefined || event.root !== root) {
    return undefined;
  }
  return { slug: event.task, ahead: event.ahead, behind: event.behind };
}

export default function extension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  let tracker: RepoTracker | undefined;
  let gitEvent: GitStatusEvent | undefined;
  let requestRender: (() => void) | undefined;
  let runStartedAt: number | undefined;
  let lastRunMs: number | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;

  const turnTime = (): TurnTime | undefined => {
    if (runStartedAt !== undefined) {
      return { elapsedMs: performance.now() - runStartedAt, running: true };
    }
    return lastRunMs === undefined
      ? undefined
      : { elapsedMs: lastRunMs, running: false };
  };

  const stopTicker = (): void => {
    clearInterval(ticker);
    ticker = undefined;
  };

  const resetTurn = (): void => {
    stopTicker();
    runStartedAt = undefined;
    lastRunMs = undefined;
  };

  config.onChange(() => requestRender?.());

  pi.events.on(GIT_STATUS, (data) => {
    if (isGitStatusEvent(data)) {
      gitEvent = data;
      requestRender?.();
    }
  });

  pi.on('session_start', (_event, ctx) => {
    resetTurn();
    if (ctx.mode !== 'tui' || !ctx.hasUI) {
      return;
    }
    ctx.ui.setFooter((tui, theme, data) => {
      const render = (): void => tui.requestRender();
      const repo = new RepoTracker(
        (command, args, options) => pi.exec(command, args, options),
        () => ctx.cwd,
        render,
      );
      const usage = usageReader();
      const unsubscribe = data.onBranchChange(() => {
        repo.request();
        render();
      });
      tracker = repo;
      requestRender = render;
      repo.request();
      return {
        render: (width) =>
          statuslineRows(
            {
              cwd: ctx.cwd,
              repo: repo.state,
              task: taskOf(gitEvent, repo.state?.root),
              sessionName: pi.getSessionName(),
              branch: data.getGitBranch(),
              model: ctx.model?.id,
              thinking: thinkingShown(ctx, pi.getThinkingLevel()),
              contextPercent: ctx.getContextUsage()?.percent,
              compactAt: compactAt(ctx, pi.getSettings().compaction),
              usage: usage(ctx.sessionManager),
              turn: turnTime(),
              statuses: data.getExtensionStatuses(),
            },
            theme,
            width,
            config.get().ascii ? ASCII : UNICODE,
          ),
        invalidate: () => undefined,
        dispose: () => {
          unsubscribe();
          repo.dispose();
          if (tracker === repo) {
            tracker = undefined;
            requestRender = undefined;
          }
        },
      };
    });
  });

  pi.on('tool_result', () => {
    tracker?.request();
  });

  pi.on('agent_start', () => {
    if (runStartedAt !== undefined || requestRender === undefined) {
      return;
    }
    runStartedAt = performance.now();
    lastRunMs = undefined;
    ticker = setInterval(() => requestRender?.(), TICK_MS);
    ticker.unref();
    requestRender();
  });

  pi.on('agent_settled', () => {
    if (runStartedAt !== undefined) {
      lastRunMs = performance.now() - runStartedAt;
      runStartedAt = undefined;
    }
    stopTicker();
    tracker?.request();
    requestRender?.();
  });

  const refresh = (): void => requestRender?.();
  pi.on('model_select', refresh);
  pi.on('thinking_level_select', refresh);
  pi.on('session_tree', refresh);
  pi.on('session_info_changed', refresh);
  pi.on('turn_end', refresh);

  pi.on('session_shutdown', () => {
    resetTurn();
    tracker?.dispose();
    tracker = undefined;
    requestRender = undefined;
  });
}
