import { basename } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
  Theme,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { displayText, editorName, gitBranch, hostOS } from './host.ts';
import { renderBanner } from './layout.ts';
import type { BannerPaint } from './layout.ts';
import { detailRows } from './rows.ts';

function modelLabel(ctx: ExtensionContext, level: string): string {
  const model = ctx.model;
  if (model === undefined) {
    return 'no model';
  }
  const id = displayText(`${model.provider}/${model.id}`);
  return model.reasoning ? `${id} · ${level}` : id;
}

function paint(theme: Theme): BannerPaint {
  return {
    block: (line, row, count) =>
      theme.fg(row < count / 2 ? 'accent' : 'borderAccent', theme.bold(line)),
    plain: (title) => theme.fg('accent', theme.bold(title)),
  };
}

export default function extension(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  let os: Promise<string> | undefined;
  let model = '';
  let refresh: (() => void) | undefined;

  function update(next: string) {
    model = next;
    refresh?.();
  }

  pi.on('model_select', (_event, ctx) => {
    update(modelLabel(ctx, pi.getThinkingLevel()));
  });
  pi.on('thinking_level_select', (event, ctx) => {
    update(modelLabel(ctx, event.level));
  });
  config.onChange(() => refresh?.());

  pi.on('session_start', async (_event, ctx) => {
    const settings = pi.getSettings();
    if (
      ctx.mode !== 'tui' ||
      settings.quietStartup === true ||
      !config.get().enabled
    ) {
      return;
    }
    os ??= hostOS(pi);
    const host = {
      os: await os,
      arch: process.arch,
      editor: editorName(settings.externalEditor),
      project: displayText(basename(ctx.cwd)),
      branch: await gitBranch(pi, ctx.cwd),
    };
    model = modelLabel(ctx, pi.getThinkingLevel());

    ctx.ui.setHeader((tui) => {
      let cache: { width: number; lines: Array<string> } | undefined;
      refresh = () => {
        cache = undefined;
        tui.requestRender();
      };
      return {
        render: (width) => {
          if (cache?.width !== width) {
            const theme = ctx.ui.theme;
            const title = config.get().title || APP_NAME;
            cache = {
              width,
              lines: renderBanner(
                title,
                detailRows({ ...host, model }, config.get(), theme),
                width,
                paint(theme),
              ),
            };
          }
          return cache.lines;
        },
        invalidate: () => {
          cache = undefined;
        },
        dispose: () => {
          refresh = undefined;
        },
      };
    });
  });
}
