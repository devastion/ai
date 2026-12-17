import { basename } from 'node:path';

import type {
  ExtensionAPI,
  ExtensionContext,
  SessionEntry,
  Theme,
} from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { frame, innerWidth } from '../lib/ui/frame.ts';
import { displayLabel, statusRow } from '../lib/ui/index.ts';
import { fit, middle, spread } from '../lib/ui/layout.ts';
import { meter } from '../lib/ui/meter.ts';
import { styles, usageTone } from '../lib/ui/style.ts';
import { breakpoints, glyphs } from '../lib/ui/tokens.ts';

const tokens = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const branchRoom = 9;

const meterCells = 20;

function identityRow(
  theme: Theme,
  width: number,
  workspace: string,
  branch: string,
  model: string,
  thinking: string,
) {
  const g = glyphs();
  const s = styles(theme);
  const icons = width >= breakpoints.icons;
  const project = s.strong((icons ? g.icon.folder : '') + workspace);
  const name = s.title((icons ? g.icon.model : '') + model);
  const level = thinking
    ? s.chrome(` ${g.dot} `) + s.tone('warning', g.icon.thinking + thinking)
    : '';
  let room = width - visibleWidth(project + name) - 2;
  if (room < 0) {
    return fit(name, width);
  }
  let right = name;
  if (room >= visibleWidth(level) + (branch ? branchRoom : 0)) {
    right += level;
    room -= visibleWidth(level);
  }
  let left = project;
  if (branch && room >= branchRoom) {
    const prefix = `  ${g.icon.branch}`;
    left += s.meta(prefix + middle(branch, room - visibleWidth(prefix)));
  }
  return spread(left, right, width);
}

function usageRow(
  theme: Theme,
  width: number,
  {
    percent,
    input,
    output,
    turns,
    elapsed,
  }: {
    percent: number | undefined;
    input: number;
    output: number;
    turns: number;
    elapsed: number;
  },
) {
  const value =
    percent !== undefined && Number.isFinite(percent)
      ? Math.max(0, Math.min(100, percent))
      : undefined;
  const g = glyphs();
  const s = styles(theme);
  const tone = usageTone(value);
  const label = value === undefined ? '?' : `${value.toFixed(1)}%`;
  const left = s.tone(tone, g.icon.context + label);
  if (visibleWidth(left) > width) {
    return fit(label, width);
  }
  const time = `${g.icon.turns}${turns} ${g.dot} ${g.icon.clock}${elapsed}m`;
  const counts = `${g.icon.input}${tokens.format(input)}  ${g.icon.output}${tokens.format(output)}  ${time}`;
  const right = s.meta(
    [counts, time].find((text) => visibleWidth(left + text) + 2 <= width) ?? '',
  );
  const gap = width - visibleWidth(left + right);

  if (value === undefined || gap < 8) {
    return left + ' '.repeat(gap) + right;
  }
  const cells = Math.min(meterCells, gap - 4);
  return (
    left +
    '  ' +
    meter(cells, value / 100, (text, filled) =>
      s.tone(filled ? tone : 'dim', text),
    ) +
    ' '.repeat(gap - cells - 2) +
    right
  );
}

function entryUsage(entry: SessionEntry) {
  switch (entry.type) {
    case 'message':
      return entry.message.role === 'assistant' ||
        entry.message.role === 'toolResult'
        ? entry.message.usage
        : undefined;
    case 'usage':
    case 'compaction':
    case 'branch_summary':
      return entry.usage;
    default:
      return undefined;
  }
}

export default function statusline(pi: ExtensionAPI): void {
  let requestRender: (() => void) | undefined;
  const refresh = () => requestRender?.();
  pi.on('model_select', refresh);
  pi.on('thinking_level_select', refresh);
  pi.on('session_tree', refresh);

  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }
    ctx.ui.setFooter((tui, theme, data) => {
      const redraw = () => tui.requestRender();
      requestRender = redraw;
      const startedAt = Date.now();
      const timer = setInterval(redraw, 60_000);
      const unsubscribe = data.onBranchChange(redraw);
      let stats:
        | {
            leaf: string | null;
            model: ExtensionContext['model'];
            percent: number | undefined;
            input: number;
            output: number;
            turns: number;
            elapsed: number;
          }
        | undefined;
      return {
        dispose() {
          clearInterval(timer);
          unsubscribe();
          requestRender = undefined;
        },
        invalidate() {},
        render(width) {
          if (width <= 0) {
            return [];
          }
          const { model, sessionManager, thinkingLevel } = ctx;
          const leaf = sessionManager.getLeafId();
          if (!stats || stats.leaf !== leaf || stats.model !== model) {
            let input = 0;
            let output = 0;
            for (const entry of sessionManager.getEntries()) {
              const usage = entryUsage(entry);
              if (usage) {
                input += usage.input;
                output += usage.output;
              }
            }
            const turns = sessionManager
              .getBranch()
              .filter(
                (entry) =>
                  entry.type === 'message' && entry.message.role === 'user',
              ).length;
            stats = {
              leaf,
              model,
              input,
              output,
              turns,
              elapsed: Math.floor((Date.now() - startedAt) / 60_000),
              percent: ctx.getContextUsage()?.percent ?? undefined,
            };
          }

          const cwd = sessionManager.getCwd();
          const workspace = displayLabel(basename(cwd) || cwd) || 'workspace';
          const branch = displayLabel(data.getGitBranch() ?? '');
          const modelLabel = displayLabel(model?.id ?? '') || 'no model';
          const thinking =
            model?.reasoning && thinkingLevel
              ? displayLabel(thinkingLevel)
              : '';
          const response = sessionManager
            .getBranch()
            .findLast(
              (entry) =>
                entry.type === 'message' &&
                entry.message.role === 'assistant' &&
                entry.message.provider !== 'router',
            );
          const routed =
            model?.provider === 'router' &&
            response?.type === 'message' &&
            response.message.role === 'assistant' &&
            response.message.model !== model?.id
              ? response.message
              : undefined;
          const routedLabel = routed
            ? `${displayLabel(routed.model)}${routed.thinkingLevel ? ` · ${displayLabel(routed.thinkingLevel)}` : ''}`
            : '';
          const thinkingLabel = routedLabel
            ? `${thinking ? `${thinking} ` : ''}${glyphs().arrow.right} ${routedLabel}`
            : thinking;
          const s = styles(theme);
          const extensions = data.getExtensionStatuses();
          const yolo = displayLabel(extensions.get('yolo') ?? '');
          const sandbox = displayLabel(extensions.get('sandbox') ?? '');
          const modes = [
            yolo && s.title(yolo, 'warning'),
            sandbox && s.meta(sandbox),
          ].filter(Boolean);
          const statuses = [...extensions]
            .filter(([key]) => key !== 'yolo' && key !== 'sandbox')
            .toSorted(([a], [b]) => a.localeCompare(b))
            .flatMap(([key, text]) => {
              const label = displayLabel(text);
              if (visibleWidth(label) === 0) {
                return [];
              }
              return [
                {
                  text: s.meta(fit(label, width)),
                  priority: key === 'ssh' ? 1 : 0,
                },
              ];
            });

          const framed = width >= breakpoints.framed;
          const inner = framed ? innerWidth(width, 'bracket') : width;
          const top = identityRow(
            theme,
            inner,
            workspace,
            branch,
            modelLabel,
            thinkingLabel,
          );
          const modeLine = modes.join(s.chrome(` ${glyphs().dot} `));
          const room = inner - visibleWidth(modeLine) - 2;

          const inline = modeLine && room >= 12;
          const bottom = usageRow(theme, inline ? room : inner, {
            ...stats,
            elapsed: Math.floor((Date.now() - startedAt) / 60_000),
          });
          const body = [top];
          if (inline) {
            body.push(`${bottom}  ${modeLine}`);
          } else {
            body.push(...modes.map((mode) => fit(mode, inner)), bottom);
          }
          const rows = framed
            ? frame(theme, width, body, { variant: 'bracket' })
            : body;
          return [...rows, ...statusRow(width, statuses)];
        },
      };
    });
  });
}
