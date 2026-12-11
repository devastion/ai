import { basename, isAbsolute, relative, sep } from 'node:path';
import type { Theme, ThemeColor } from '@earendil-works/pi-coding-agent';
import {
  replaceControlCharacters,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
} from '@earendil-works/pi-tui';
import type { Glyphs } from './glyphs.ts';
import type { RepoState } from './git.ts';
import type { UsageTotals } from './usage.ts';

const CONTEXT_WARNING = 75;
const CONTEXT_CRITICAL = 90;
const CONTEXT_WARNING_MARGIN = 10;
const WIDE_BAR_CELLS = 8;
const NARROW_BAR_CELLS = 5;
const EDGE = ' ';
const MIN_GAP = 2;
const THOUSAND = 1000;
const MILLION = 1_000_000;
const SINGLE_DIGIT_LIMIT = 10;
const MIN_SHOWN_COST = 0.01;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

export type StatuslineTheme = Pick<Theme, 'fg'>;

export interface TurnTime {
  elapsedMs: number;
  running: boolean;
}

export interface TaskProgress {
  slug: string;
  ahead: number;
  behind: number;
}

export interface StatuslineState {
  cwd: string;
  repo: RepoState | undefined;
  task: TaskProgress | undefined;
  sessionName: string | undefined;
  branch: string | null;
  model: string | undefined;
  thinking: string | undefined;
  contextPercent: number | null | undefined;
  compactAt: number | undefined;
  usage: UsageTotals;
  turn: TurnTime | undefined;
  statuses: ReadonlyMap<string, string>;
}

function plain(text: string): string {
  return replaceControlCharacters(stripTerminalSequences(text));
}

function oneLine(text: string): string {
  return text
    .replaceAll(/[\r\n\t]/gu, ' ')
    .replaceAll(/ +/gu, ' ')
    .trim();
}

export function location(cwd: string, root: string | undefined): string {
  if (root === undefined) {
    return cwd;
  }
  const inside = relative(root, cwd);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return cwd;
  }
  const name = basename(root) || root;
  return inside ? `${name}${sep}${inside}` : name;
}

function compactNumber(value: number): string {
  const scaled = (divisor: number, suffix: string): string => {
    const quotient = value / divisor;
    const digits = quotient >= SINGLE_DIGIT_LIMIT ? 0 : 1;
    return `${Number(quotient.toFixed(digits))}${suffix}`;
  };
  if (value >= MILLION) {
    return scaled(MILLION, 'M');
  }
  return value >= THOUSAND ? scaled(THOUSAND, 'k') : String(Math.round(value));
}

function formatCost(cost: number): string {
  return cost > 0 && cost < MIN_SHOWN_COST ? '<$0.01' : `$${cost.toFixed(2)}`;
}

function splitCost(usage: UsageTotals): string {
  return `${formatCost(usage.promptCost)}/${formatCost(usage.cost)}`;
}

function formatClock(durationMs: number): string {
  const seconds = Math.max(0, Math.floor(durationMs / MS_PER_SECOND));
  const parts = [
    Math.floor(seconds / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE,
    seconds % SECONDS_PER_MINUTE,
  ];
  if (seconds >= SECONDS_PER_HOUR) {
    parts.unshift(Math.floor(seconds / SECONDS_PER_HOUR));
  }
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

function turnLabel(
  turn: TurnTime | undefined,
  theme: StatuslineTheme,
  glyphs: Glyphs,
): string {
  if (turn === undefined) {
    return '';
  }
  return theme.fg(
    turn.running ? 'accent' : 'dim',
    `${glyphs.clock} ${formatClock(turn.elapsedMs)}`,
  );
}

function contextBar(percent: number, cells: number, glyphs: Glyphs): string {
  const filled = Math.min(
    cells,
    Math.max(0, Math.round((percent / 100) * cells)),
  );
  return glyphs.barFull.repeat(filled) + glyphs.barEmpty.repeat(cells - filled);
}

function spread(
  left: string,
  right: string,
  width: number,
): string | undefined {
  const gap =
    width - visibleWidth(left) - visibleWidth(right) - EDGE.length * 2;
  return gap < MIN_GAP
    ? undefined
    : `${EDGE}${left}${' '.repeat(gap)}${right}${EDGE}`;
}

function truncateLine(text: string, width: number, glyphs: Glyphs): string {
  return truncateToWidth(`${EDGE}${text}`, width, glyphs.ellipsis);
}

function fitRow(
  lefts: ReadonlyArray<string>,
  rights: ReadonlyArray<string>,
  width: number,
  glyphs: Glyphs,
): string {
  for (const left of lefts) {
    for (const right of rights) {
      const row = spread(left, right, width);
      if (row !== undefined) {
        return row;
      }
    }
  }
  return truncateLine(lefts.at(-1) ?? '', width, glyphs);
}

function join(...parts: ReadonlyArray<string>): string {
  return parts.filter(Boolean).join('  ');
}

function branchLabel(
  state: StatuslineState,
  theme: StatuslineTheme,
  glyphs: Glyphs,
  withChanges: boolean,
): string {
  if (!state.branch) {
    return '';
  }
  const operation = state.repo?.operation;
  const color = operation ? 'warning' : 'mdLink';
  const name = theme.fg(color, `${glyphs.branch} ${plain(state.branch)}`);
  const marker = operation
    ? theme.fg('warning', `${glyphs.warning} ${operation}`)
    : '';
  const task = state.task
    ? theme.fg(
        'accent',
        `task ${plain(state.task.slug)} ↑${state.task.ahead} ↓${state.task.behind}`,
      )
    : '';
  const dirty = withChanges ? state.repo?.dirty : undefined;
  const changes = dirty
    ? [
        dirty.staged ? theme.fg('success', `+${dirty.staged}`) : '',
        dirty.modified ? theme.fg('warning', `~${dirty.modified}`) : '',
        dirty.untracked ? theme.fg('muted', `?${dirty.untracked}`) : '',
      ]
    : [];
  return [name, marker, task, ...changes].filter(Boolean).join(' ');
}

function locationRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
  glyphs: Glyphs,
): string {
  const place = (text: string): string => theme.fg('muted', plain(text));
  const folder = basename(state.cwd) || state.cwd;
  const session = state.sessionName
    ? theme.fg('dim', plain(state.sessionName))
    : '';
  const branch = branchLabel(state, theme, glyphs, true);
  const bareBranch = branchLabel(state, theme, glyphs, false);
  const model = theme.fg('accent', plain(state.model ?? 'no model'));
  const thinking = state.thinking
    ? `${model}${theme.fg('dim', ` ${glyphs.separator} `)}${theme.fg('muted', plain(state.thinking))}`
    : model;
  return fitRow(
    [
      join(place(location(state.cwd, state.repo?.root)), session, branch),
      join(place(folder), branch),
      join(place(folder), bareBranch),
      bareBranch || place(folder),
    ],
    [thinking, model],
    width,
    glyphs,
  );
}

function contextColor(
  percent: number,
  compactAt: number | undefined,
): ThemeColor {
  const critical = compactAt ?? CONTEXT_CRITICAL;
  const warning =
    compactAt === undefined
      ? CONTEXT_WARNING
      : compactAt - CONTEXT_WARNING_MARGIN;
  if (percent >= critical) {
    return 'error';
  }
  return percent >= warning ? 'warning' : 'muted';
}

function contextMarker(color: ThemeColor, glyphs: Glyphs): string {
  if (color === 'error') {
    return `${glyphs.critical} `;
  }
  return color === 'warning' ? `${glyphs.warning} ` : '';
}

function usageRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
  glyphs: Glyphs,
): string {
  const percent = state.contextPercent ?? undefined;
  const color = contextColor(percent ?? 0, state.compactAt);
  const marker = contextMarker(color, glyphs);
  const label = percent === undefined ? '?' : `${Math.round(percent)}%`;
  const meter = (cells: number): string =>
    theme.fg(
      color,
      `${marker}ctx ${contextBar(percent ?? 0, cells, glyphs)} ${label}`,
    );
  const tokens = theme.fg(
    'muted',
    `${glyphs.up}${compactNumber(state.usage.input)} ${glyphs.down}${compactNumber(state.usage.output)}`,
  );
  const split = theme.fg('muted', splitCost(state.usage));
  const cost = theme.fg('muted', formatCost(state.usage.cost));
  const turn = turnLabel(state.turn, theme, glyphs);
  return fitRow(
    [
      meter(WIDE_BAR_CELLS),
      meter(NARROW_BAR_CELLS),
      theme.fg(color, `${marker}ctx ${label}`),
    ],
    [join(turn, tokens, split), join(turn, split), join(turn, cost), cost],
    width,
    glyphs,
  );
}

function statusRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
  glyphs: Glyphs,
): string | undefined {
  const labels = [...state.statuses]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, text]) => oneLine(text) || []);
  if (labels.length === 0) {
    return undefined;
  }
  return truncateLine(
    labels.join(theme.fg('dim', ` ${glyphs.separator} `)),
    width,
    glyphs,
  );
}

export function statuslineRows(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
  glyphs: Glyphs,
): Array<string> {
  return [
    locationRow(state, theme, width, glyphs),
    usageRow(state, theme, width, glyphs),
    statusRow(state, theme, width, glyphs),
  ].filter((row) => row !== undefined);
}
