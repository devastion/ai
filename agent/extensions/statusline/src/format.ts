/* oxlint-disable typescript/prefer-readonly-parameter-types -- orderStatuses takes a ReadonlyMap, which the rule cannot see through */
import type { Tone } from './colors.ts';
import {
  CACHE_GOOD_PCT,
  CACHE_WARN_PCT,
  COST_ERROR_USD,
  COST_WARN_USD,
  USAGE_ERROR_PCT,
  USAGE_WARN_PCT,
} from './thresholds.ts';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const MS_PER_SECOND = 1000;
const THOUSAND = 1000;
const TEN_THOUSAND = 10_000;
const MILLION = 1_000_000;
const HUNDRED = 100;
const TEN = 10;
const PAD_WIDTH = 2;
const BAR_CELL_DIVISOR = 12;
const BAR_MIN_CELLS = 8;
const BAR_MAX_CELLS = 16;
const ELLIPSIS = '…';

/** Replaces a leading home directory with `~`, then keeps the last `max - 1` characters after `…`. */
export function shortenPath(path: string, home: string, max: number): string {
  const rest = path.slice(home.length);
  const underHome =
    home !== '' &&
    path.startsWith(home) &&
    (rest === '' || rest.startsWith('/') || rest.startsWith('\\'));
  const shown = underHome ? `~${rest}` : path;
  return shown.length > max ? `${ELLIPSIS}${shown.slice(-(max - 1))}` : shown;
}

/** `950`, `4.2k`, `42k`, `1.2M`. */
export function formatTokens(count: number): string {
  if (count < THOUSAND) {
    return String(Math.round(count));
  }
  if (count < TEN_THOUSAND) {
    const tenths = Math.round(count / HUNDRED) / TEN;
    return tenths < TEN ? `${tenths.toFixed(1)}k` : '10k';
  }
  if (count < MILLION) {
    const thousands = Math.round(count / THOUSAND);
    return thousands < THOUSAND ? `${String(thousands)}k` : '1.0M';
  }
  return `${(count / MILLION).toFixed(1)}M`;
}

function pad2(value: number): string {
  return String(value).padStart(PAD_WIDTH, '0');
}

/** Stopwatch duration from seconds: `9s`, `3m 05s`, `1h 20m`. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  if (seconds < SECONDS_PER_MINUTE) {
    return `${String(seconds)}s`;
  }
  if (seconds < SECONDS_PER_HOUR) {
    const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
    return `${String(minutes)}m ${pad2(seconds % SECONDS_PER_MINUTE)}s`;
  }
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  return `${String(hours)}h ${pad2(Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE))}m`;
}

/** Time until a reset, from milliseconds: `45m`, `1h 20m`, `2d 3h`. */
export function formatReset(remainingMs: number): string {
  const seconds = Math.max(0, Math.floor(remainingMs / MS_PER_SECOND));
  if (seconds < SECONDS_PER_HOUR) {
    return `${String(Math.floor(seconds / SECONDS_PER_MINUTE))}m`;
  }
  if (seconds < SECONDS_PER_DAY) {
    const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    return `${String(Math.floor(seconds / SECONDS_PER_HOUR))}h ${String(minutes)}m`;
  }
  const hours = Math.floor((seconds % SECONDS_PER_DAY) / SECONDS_PER_HOUR);
  return `${String(Math.floor(seconds / SECONDS_PER_DAY))}d ${String(hours)}h`;
}

export function formatMoney(dollars: number): string {
  return `$${dollars.toFixed(PAD_WIDTH)}`;
}

/** Colour for a context or rate-limit percentage. */
export function toneByUsage(percent: number): Tone {
  if (percent < USAGE_WARN_PCT) {
    return 'success';
  }
  return percent < USAGE_ERROR_PCT ? 'warning' : 'error';
}

export function toneByCache(percent: number): Tone {
  if (percent >= CACHE_GOOD_PCT) {
    return 'success';
  }
  return percent >= CACHE_WARN_PCT ? 'warning' : 'error';
}

export function toneByCost(dollars: number): Tone {
  if (dollars < COST_WARN_USD) {
    return 'dim';
  }
  return dollars < COST_ERROR_USD ? 'warning' : 'error';
}

const THINKING_TONES: Readonly<Record<string, Tone>> = {
  minimal: 'dim',
  low: 'muted',
  medium: 'accent',
  high: 'warning',
  xhigh: 'error',
  max: 'error',
};

/**
 * Levels in pi 1.7.0 (pi-agent-core `ThinkingLevel`): off, minimal, low, medium, high, xhigh, max.
 * An unknown level gets `accent`.
 */
export function thinkingTone(level: string): Tone {
  return THINKING_TONES[level] ?? 'accent';
}

export type BarInput = {
  /** Used tokens; `undefined` when pi cannot tell (right after compaction). */
  readonly used: number | undefined;
  readonly window: number;
  /** Compaction reserve; `undefined` when compaction is off, which draws no marker. */
  readonly reserve: number | undefined;
  readonly cells: number;
};

export type Bar = {
  readonly text: string;
  readonly filled: number;
  readonly marker: number | undefined;
  readonly numbers: string;
  readonly tone: Tone;
};

/** Bar width in cells for a terminal width. */
export function barCells(terminalWidth: number): number {
  return Math.min(
    BAR_MAX_CELLS,
    Math.max(BAR_MIN_CELLS, Math.floor(terminalWidth / BAR_CELL_DIVISOR)),
  );
}

function barTone(input: BarInput): Tone {
  const { used, window, reserve } = input;
  if (used === undefined) {
    return 'dim';
  }
  if (reserve !== undefined && used > window - reserve) {
    return 'error';
  }
  return toneByUsage((used / window) * HUNDRED);
}

export function contextBar(input: BarInput): Bar {
  const { used, window, reserve, cells } = input;
  const filled = used === undefined ? 0 : Math.min(cells, Math.round((used / window) * cells));
  const marker =
    reserve === undefined
      ? undefined
      : Math.min(cells - 1, Math.max(0, Math.floor(((window - reserve) / window) * cells)));
  const text = Array.from({ length: cells }, (_unused, index) => {
    if (index === marker) {
      return '│';
    }
    return index < filled ? '█' : '░';
  }).join('');
  const usedText = used === undefined ? '?' : formatTokens(used);
  return {
    text,
    filled,
    marker,
    numbers: `${usedText}/${formatTokens(window)}`,
    tone: barTone(input),
  };
}

const ESCAPE = 27;
const LAST_CONTROL = 31;
const DELETE = 127;
const SGR = new RegExp(`${String.fromCodePoint(ESCAPE)}\\[[0-9;]*m`, 'gu');

function stripControl(text: string): string {
  let kept = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    kept += code > LAST_CONTROL && code !== DELETE ? char : '';
  }
  return kept;
}

/** Removes control characters except ANSI colour (SGR) sequences. */
export function sanitizeStatus(text: string): string {
  const parts: string[] = [];
  let last = 0;
  for (const match of text.matchAll(SGR)) {
    parts.push(stripControl(text.slice(last, match.index)), match[0]);
    last = match.index + match[0].length;
  }
  parts.push(stripControl(text.slice(last)));
  return parts.join('');
}

/** `checkpoint` first, then `mcp`, then the rest by id. Hidden ids and empty texts are skipped. */
export function orderStatuses(
  statuses: ReadonlyMap<string, string>,
  hidden: readonly string[],
): string[] {
  const first = ['checkpoint', 'mcp'];
  const ids = [...statuses.keys()].filter((id) => !hidden.includes(id));
  const rest = ids.filter((id) => !first.includes(id)).toSorted((a, b) => a.localeCompare(b, 'en'));
  return [...first.filter((id) => ids.includes(id)), ...rest]
    .map((id) => sanitizeStatus(statuses.get(id) ?? '').trim())
    .filter((text) => text !== '');
}
