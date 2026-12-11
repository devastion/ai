import { defineExtensionConfig } from '@devastion/config/extension';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { RepoTracker } from './git.ts';
import { statuslineRows } from './render.ts';
import { usageReader } from './usage.ts';

function thinkingShown(
  ctx: ExtensionContext,
  level: string,
): string | undefined {
  return ctx.model?.reasoning && level !== 'off' ? level : undefined;
}

export default function extension(pi: ExtensionAPI): void {
  defineExtensionConfig(pi, { name, schema });
  let tracker: RepoTracker | undefined;
  let requestRender: (() => void) | undefined;

  pi.on('session_start', (_event, ctx) => {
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
              sessionName: pi.getSessionName(),
              branch: data.getGitBranch(),
              model: ctx.model?.id,
              thinking: thinkingShown(ctx, pi.getThinkingLevel()),
              contextPercent: ctx.getContextUsage()?.percent,
              usage: usage(ctx.sessionManager),
              statuses: data.getExtensionStatuses(),
            },
            theme,
            width,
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

  pi.on('agent_settled', () => {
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
    tracker?.dispose();
    tracker = undefined;
    requestRender = undefined;
  });
}
