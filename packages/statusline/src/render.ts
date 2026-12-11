import { basename, isAbsolute, relative, sep } from 'node:path';
import type { Theme, ThemeColor } from '@earendil-works/pi-coding-agent';
import {
  replaceControlCharacters,
  stripTerminalSequences,
  truncateToWidth,
  visibleWidth,
} from '@earendil-works/pi-tui';
import type { RepoState } from './git.ts';
import type { UsageTotals } from './usage.ts';

const CONTEXT_WARNING = 75;
const CONTEXT_CRITICAL = 90;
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

export interface StatuslineState {
  cwd: string;
  repo: RepoState | undefined;
  sessionName: string | undefined;
  branch: string | null;
  model: string | undefined;
  thinking: string | undefined;
  contextPercent: number | null | undefined;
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

function turnLabel(turn: TurnTime | undefined, theme: StatuslineTheme): string {
  if (turn === undefined) {
    return '';
  }
  return theme.fg(
    turn.running ? 'accent' : 'dim',
    `⏱ ${formatClock(turn.elapsedMs)}`,
  );
}

function contextBar(percent: number, cells: number): string {
  const filled = Math.min(
    cells,
    Math.max(0, Math.round((percent / 100) * cells)),
  );
  return '█'.repeat(filled) + '░'.repeat(cells - filled);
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

function truncateLine(text: string, width: number): string {
  return truncateToWidth(`${EDGE}${text}`, width, '…');
}

function fitRow(
  lefts: ReadonlyArray<string>,
  rights: ReadonlyArray<string>,
  width: number,
): string {
  for (const left of lefts) {
    for (const right of rights) {
      const row = spread(left, right, width);
      if (row !== undefined) {
        return row;
      }
    }
  }
  return truncateLine(lefts.at(-1) ?? '', width);
}

function join(...parts: ReadonlyArray<string>): string {
  return parts.filter(Boolean).join('  ');
}

function branchLabel(state: StatuslineState, theme: StatuslineTheme): string {
  if (!state.branch) {
    return '';
  }
  const dirty = state.repo?.dirty;
  const changes = dirty
    ? [
        dirty.staged ? theme.fg('success', `+${dirty.staged}`) : '',
        dirty.modified ? theme.fg('warning', `~${dirty.modified}`) : '',
        dirty.untracked ? theme.fg('muted', `?${dirty.untracked}`) : '',
      ]
    : [];
  return [theme.fg('mdLink', `⎇ ${plain(state.branch)}`), ...changes]
    .filter(Boolean)
    .join(' ');
}

function locationRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
): string {
  const place = (text: string): string => theme.fg('muted', plain(text));
  const folder = basename(state.cwd) || state.cwd;
  const session = state.sessionName
    ? theme.fg('dim', plain(state.sessionName))
    : '';
  const branch = branchLabel(state, theme);
  const model = theme.fg('accent', plain(state.model ?? 'no model'));
  const thinking = state.thinking
    ? `${model}${theme.fg('dim', ' · ')}${theme.fg('muted', plain(state.thinking))}`
    : model;
  return fitRow(
    [
      join(place(location(state.cwd, state.repo?.root)), session, branch),
      join(place(folder), branch),
      branch || place(folder),
    ],
    [thinking, model],
    width,
  );
}

function contextColor(percent: number): ThemeColor {
  if (percent >= CONTEXT_CRITICAL) {
    return 'error';
  }
  return percent >= CONTEXT_WARNING ? 'warning' : 'muted';
}

function usageRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
): string {
  const percent = state.contextPercent ?? undefined;
  const color = contextColor(percent ?? 0);
  const label = percent === undefined ? '?' : `${Math.round(percent)}%`;
  const meter = (cells: number): string =>
    theme.fg(color, `ctx ${contextBar(percent ?? 0, cells)} ${label}`);
  const tokens = theme.fg(
    'muted',
    `↑${compactNumber(state.usage.input)} ↓${compactNumber(state.usage.output)}`,
  );
  const cost = theme.fg('muted', formatCost(state.usage.cost));
  const turn = turnLabel(state.turn, theme);
  return fitRow(
    [
      meter(WIDE_BAR_CELLS),
      meter(NARROW_BAR_CELLS),
      theme.fg(color, `ctx ${label}`),
    ],
    [join(turn, tokens, cost), join(turn, cost), cost],
    width,
  );
}

function statusRow(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
): string | undefined {
  const labels = [...state.statuses]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, text]) => oneLine(text) || []);
  if (labels.length === 0) {
    return undefined;
  }
  return truncateLine(labels.join(theme.fg('dim', ' · ')), width);
}

export function statuslineRows(
  state: StatuslineState,
  theme: StatuslineTheme,
  width: number,
): Array<string> {
  return [
    locationRow(state, theme, width),
    usageRow(state, theme, width),
    statusRow(state, theme, width),
  ].filter((row) => row !== undefined);
}
