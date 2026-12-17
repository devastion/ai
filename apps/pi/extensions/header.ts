import { homedir } from 'node:os';
import { basename } from 'node:path';

import { VERSION } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
  Theme,
} from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { frame } from '../lib/ui/frame.ts';
import { displayLabel, statusRow } from '../lib/ui/index.ts';
import { center, fit, pad } from '../lib/ui/layout.ts';
import { gradient, styles } from '../lib/ui/style.ts';
import { breakpoints, glyphs } from '../lib/ui/tokens.ts';

const WORDMARK = [
  '████  █████ ██ ██ █████ █████ █████ █████ █████ ██  ██',
  '██ ██ ███   ██ ██ ██ ██ ███     ██    ██  ██ ██ ███ ██',
  '██ ██ ██    ██ ██ █████   ███   ██    ██  ██ ██ ██ ███',
  '████  █████  ███  ██ ██ █████   ██  █████ █████ ██  ██',
] as const;

const markWidth = Math.max(...WORDMARK.map(visibleWidth));

function wordmark(theme: Theme): Array<string> {
  const { block } = glyphs();
  return WORDMARK.map((line) => gradient(theme, line.replaceAll('█', block)));
}

function lastActive(timestamp: string) {
  const minutes = Math.floor((Date.now() - Date.parse(timestamp)) / 60_000);
  if (!Number.isFinite(minutes)) {
    return '';
  }
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  if (minutes < 1440) {
    return `${Math.floor(minutes / 60)}h ago`;
  }
  return `${Math.floor(minutes / 1440)}d ago`;
}

export default function header(pi: ExtensionAPI): void {
  let refresh: ((ctx: ExtensionContext) => void) | undefined;
  const redraw = (_event: unknown, ctx: ExtensionContext) => refresh?.(ctx);
  const clear = () => {
    refresh = undefined;
  };
  const readDetails = ({ model, thinkingLevel }: ExtensionContext) => {
    const id = displayLabel(model?.id ?? 'no model');
    const modelName = model
      ? displayLabel(`${model.provider}/${model.id}`)
      : id;
    return {
      session: displayLabel(pi.getSessionName() ?? ''),
      modelName,
      thinking: model?.reasoning ? thinkingLevel : undefined,
      id,
    };
  };

  pi.on('model_select', redraw);
  pi.on('thinking_level_select', redraw);
  pi.on('session_info_changed', redraw);
  pi.on('session_shutdown', clear);

  pi.on('session_start', (_event, ctx) => {
    if (
      ctx.mode !== 'tui' ||
      !ctx.hasUI ||
      pi.getSettings().quietStartup === true
    ) {
      return;
    }
    const home = homedir();
    const workspace = displayLabel(
      ctx.cwd === home || ctx.cwd.startsWith(`${home}/`)
        ? `~${ctx.cwd.slice(home.length)}`
        : ctx.cwd,
    );
    const folder = displayLabel(basename(ctx.cwd) || ctx.cwd);

    const messages = ctx.sessionManager
      .getBranch()
      .filter(
        (entry) =>
          entry.type === 'message' &&
          (entry.message.role === 'user' || entry.message.role === 'assistant'),
      );
    const last = messages.at(-1);
    const activity = last ? lastActive(last.timestamp) : '';

    ctx.ui.setHeader((tui, theme) => {
      const commands = pi.getCommands();
      const skills = commands.filter(({ source }) => source === 'skill').length;
      const tools = pi.getActiveTools().length;
      let details = readDetails(ctx);
      refresh = (current) => {
        details = readDetails(current);
        tui.requestRender();
      };

      return {
        render(width) {
          if (width <= 0) {
            return [];
          }
          const g = glyphs();
          const s = styles(theme);
          const dot = s.chrome(` ${g.dot} `);
          const brand = s.title('devastion');

          if (width < breakpoints.framed) {
            const [row] = statusRow(width, [
              { text: s.accent(fit(folder, width)), priority: 2 },
              { text: details.id, priority: 1 },
            ]);
            return [center(brand, width), center(row ?? '', width)];
          }

          const version = dot + s.meta(`Pi ${VERSION}`);
          const path =
            visibleWidth(workspace + version) <= width ? workspace : folder;
          const thinking = details.thinking
            ? dot + s.tone('warning', details.thinking)
            : '';
          const model =
            visibleWidth(details.modelName + thinking) <= width
              ? details.modelName
              : details.id;
          const counts =
            dot + s.meta(`${tools} tools`) + dot + s.meta(`${skills} skills`);
          const lines = width >= markWidth ? [...wordmark(theme), ''] : [brand];
          lines.push(
            s.strong(path) +
              (visibleWidth(path + version) <= width ? version : ''),
            model +
              thinking +
              (visibleWidth(model + thinking + counts) <= width ? counts : ''),
          );

          if (last || details.session) {
            const size = Math.min(width, markWidth);
            const rows = [
              s.title(
                `${g.icon.session}${details.session || 'Resumed session'}`,
              ),
            ];
            if (last) {
              const count = `${messages.length} message${messages.length === 1 ? '' : 's'}`;
              const history = `last active ${activity}`;
              const full = s.meta(count) + dot + s.meta(history);
              rows.push(
                activity && visibleWidth(full) <= size - 4
                  ? full
                  : s.meta(count) + (activity ? dot + s.meta(activity) : ''),
              );
            }
            lines.push('', ...frame(theme, size, rows, { align: 'center' }));
          } else {
            const size = 27;
            const hint = (key: string, label: string) =>
              s.accent(pad(key, 10)) + s.meta(label);
            const commands = frame(
              theme,
              size,
              [
                hint('/resume', 'Open session'),
                hint('/palette', 'All commands'),
                hint('/model', 'Switch model'),
                hint('/tree', 'Session tree'),
                hint('/doctor', 'Diagnostics'),
              ],
              { title: 'Commands' },
            );
            const shortcuts = frame(
              theme,
              size,
              [
                hint('Esc', 'Normal mode'),
                hint('@', 'Attach file'),
                hint('!', 'Run shell'),
                hint('/', 'Commands'),
                hint('Ctrl+C', 'Interrupt'),
              ],
              { title: 'Shortcuts' },
            );
            lines.push('');
            if (width >= size * 2 + 2) {
              lines.push(
                ...commands.map((row, i) => `${row}  ${shortcuts[i]}`),
              );
            } else {
              lines.push(
                ...commands,
                s.meta(`Esc normal mode ${g.dot} @ files`),
              );
            }
          }
          return lines.map((line) => center(line, width));
        },
        invalidate() {},
        dispose: clear,
      };
    });
  });
}
