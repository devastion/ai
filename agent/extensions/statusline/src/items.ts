/** Turns cached state into styled items. Pure: the clock and the statuses come in as arguments. */
import { formatDuration } from '@devastion/pi-lib';

import type { Painter } from './colors.ts';
import {
  barCells,
  contextBar,
  formatTokens,
  formatMoney,
  formatReset,
  orderStatuses,
  shortenPath,
  thinkingTone,
  toneByCost,
  toneByUsage,
} from './format.ts';
import { badges, branchTone } from './git.ts';
import type { GitInfo } from './git.ts';
import type { Item, LineSpec } from './layout.ts';
import type { RateLimit } from './ratelimit.ts';
import type { StatusState } from './store.ts';
import { skillName } from './usage.ts';

const MS_PER_SECOND = 1000;

function optional(item: Item | undefined): Item[] {
  return item === undefined ? [] : [item];
}

function badgesItem(git: GitInfo, paint: Painter): Item | undefined {
  const shown = badges(git);
  if (shown.length === 0) {
    return undefined;
  }
  const inner = shown.map((badge) => paint(badge.tone, badge.text)).join(paint('dim', ' '));
  return { id: 'badges', text: `${paint('dim', '[')}${inner}${paint('dim', ']')}` };
}

function diffItem(git: GitInfo, paint: Painter): Item | undefined {
  if (git.added + git.removed <= 0) {
    return undefined;
  }
  const text = `${paint('success', `+${String(git.added)}`)} ${paint('error', `-${String(git.removed)}`)}`;
  return { id: 'diff', text };
}

function gitItems(state: StatusState, paint: Painter): Item[] {
  const { git } = state;
  if (git === undefined) {
    return [];
  }
  return [
    { id: 'branch', text: paint(branchTone(git), `on ⎇ ${git.branch}`) },
    ...optional(badgesItem(git, paint)),
    ...optional(diffItem(git, paint)),
  ];
}

function skillsItem(state: StatusState, paint: Painter): Item | undefined {
  if (state.skills.length === 0) {
    return undefined;
  }
  const names = state.skills.slice(0, state.config.maxSkills).map((path) => skillName(path));
  const more = state.skills.length - names.length;
  const tail = more > 0 ? ` +${String(more)}` : '';
  return { id: 'skills', text: paint('dim', `◆ ${names.join(', ')}${tail}`) };
}

function line1(state: StatusState, paint: Painter): LineSpec {
  const path = shortenPath(state.cwd, state.home, state.config.pathMaxChars);
  const [branch, ...gitRest] = gitItems(state, paint);
  const left: Item[] = [
    { id: 'path', text: paint('accent', path) },
    ...optional(branch),
    ...gitRest,
    ...optional(skillsItem(state, paint)),
    ...(state.sessionName === undefined
      ? []
      : [{ id: 'name' as const, text: paint('dim', `✎ ${state.sessionName}`) }]),
  ];
  const right: Item[] = [
    ...(state.model === undefined
      ? []
      : [{ id: 'model' as const, text: paint('accent', `◈ ${state.model.name}`) }]),
    ...(state.thinking === 'off'
      ? []
      : [
          {
            id: 'thinking' as const,
            text: paint(thinkingTone(state.thinking), `✦ ${state.thinking}`),
          },
        ]),
  ];
  return { left, right };
}

function windowText(limit: RateLimit, now: number): string {
  const remaining = limit.resetAt === undefined ? 0 : limit.resetAt - now;
  const reset = remaining > 0 ? ` ${formatReset(remaining)}` : '';
  return `${limit.label} ${String(Math.round(limit.usedPct))}%${reset}`;
}

/**
 * The most used window comes first as `rate`; the others follow as `rate-extra`, which the layout
 * drops first on a narrow line. A window past a reset that clears it is stale and left out.
 */
function rateItems(state: StatusState, paint: Painter, now: number): Item[] {
  const windows =
    state.model === undefined ? undefined : state.rateLimits.get(state.model.provider);
  const live = (windows ?? []).filter(
    (limit) => limit.expiresAtReset !== true || limit.resetAt === undefined || limit.resetAt > now,
  );
  return live
    .toSorted((a, b) => b.usedPct - a.usedPct)
    .map((limit, index) => {
      const tone = toneByUsage(limit.usedPct);
      const text = windowText(limit, now);
      return index === 0
        ? { id: 'rate' as const, text: paint(tone, `◔ ${text}`) }
        : { id: 'rate-extra' as const, text: `${paint('dim', '·')} ${paint(tone, text)}` };
    });
}

function stopwatchItem(state: StatusState, paint: Painter, now: number): Item | undefined {
  const { run } = state;
  if (run === undefined) {
    return undefined;
  }
  const seconds = ((run.endedAt ?? now) - run.startedAt) / MS_PER_SECOND;
  let tone: 'warning' | 'accent' | 'dim' = run.endedAt === undefined ? 'accent' : 'dim';
  if (seconds > state.config.stopwatchWarnSec) {
    tone = 'warning';
  }
  return { id: 'stopwatch', text: paint(tone, `⏱ ${formatDuration(seconds)}`) };
}

function tokensItem(state: StatusState, paint: Painter): Item | undefined {
  const { input, output } = state.tokens;
  if (input + output <= 0) {
    return undefined;
  }
  return {
    id: 'tokens',
    text: paint('dim', `↑${formatTokens(input)} ↓${formatTokens(output)}`),
  };
}

const BAR_GLYPH = { filled: '▰', empty: '▱', marker: '┃' } as const;
const PERCENT = 100;

/** Filled cells take the usage tone, empty cells recede, the compaction marker stands out. */
function renderBar(
  bar: ReturnType<typeof contextBar>,
  context: { readonly used: number | undefined; readonly window: number },
  paint: Painter,
): string {
  const cells = Array.from(bar.text, (_char, index) => {
    if (index === bar.marker) {
      return paint('warning', BAR_GLYPH.marker);
    }
    return index < bar.filled ? paint(bar.tone, BAR_GLYPH.filled) : paint('dim', BAR_GLYPH.empty);
  }).join('');
  const percent =
    context.used === undefined
      ? ''
      : ` ${String(Math.round((context.used / context.window) * PERCENT))}%`;
  return `${cells}${paint(bar.tone, percent)} ${paint('muted', bar.numbers)}`;
}

function line2(input: ItemsInput, paint: Painter): LineSpec {
  const { state, width, now, statuses } = input;
  const left: Item[] = [];
  if (state.context !== undefined) {
    const bar = contextBar({ ...state.context, cells: barCells(width) });
    left.push({ id: 'context', text: renderBar(bar, state.context, paint) });
  }
  if (state.cache !== undefined) {
    left.push({
      id: 'cache',
      text: paint(state.cache.tone, `cache ${String(state.cache.percent)}%`),
    });
  }
  const shownStatuses = orderStatuses(statuses, state.config.hideStatuses);
  const right: Item[] = [
    ...optional(tokensItem(state, paint)),
    ...(state.cost > 0
      ? [
          {
            id: 'cost' as const,
            text: paint(toneByCost(state.cost), `◎ ${formatMoney(state.cost)}`),
          },
        ]
      : []),
    ...rateItems(state, paint, now),
    ...optional(stopwatchItem(state, paint, now)),
    ...(shownStatuses.length === 0
      ? []
      : [{ id: 'statuses' as const, text: paint('dim', shownStatuses.join(' ')) }]),
  ];
  return { left, right };
}

export type ItemsInput = {
  readonly state: StatusState;
  readonly width: number;
  readonly now: number;
  readonly statuses: ReadonlyMap<string, string>;
};

export function buildLines(input: ItemsInput, paint: Painter): [LineSpec, LineSpec] {
  return [line1(input.state, paint), line2(input, paint)];
}
