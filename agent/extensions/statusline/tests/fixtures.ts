/* oxlint-disable eslint/no-magic-numbers, typescript/prefer-readonly-parameter-types -- fixture data and a state object that holds a ReadonlyMap */
import { makePainter } from '../src/colors.ts';
import { PI_TUI_MEASURE } from '../src/footer.ts';
import type { GitInfo } from '../src/git.ts';
import { buildLines } from '../src/items.ts';
import { layout } from '../src/layout.ts';
import { initialState } from '../src/store.ts';
import type { StatusState } from '../src/store.ts';

export const NOW = 1_000_000_000_000;

export const GIT: GitInfo = {
  branch: 'main',
  staged: 2,
  modified: 3,
  untracked: 1,
  conflicts: 0,
  ahead: 1,
  behind: 0,
  initial: false,
  stashes: 0,
  added: 120,
  removed: 14,
};

/** Every item visible. */
export function fullState(): StatusState {
  return {
    ...initialState(),
    cwd: '/home/u/src/app',
    home: '/home/u',
    git: GIT,
    skills: ['/repo/.agents/skills/harnessing-pi/SKILL.md'],
    sessionName: 'auth-refactor',
    model: { name: 'claude-opus-5-5', provider: 'anthropic' },
    thinking: 'high',
    context: { used: 42_000, window: 200_000, reserve: 16_384 },
    cache: { percent: 81, tone: 'success' },
    cost: 0.42,
    rateLimits: new Map([['anthropic', { label: '5h', usedPct: 37, resetAt: NOW + 80 * 60_000 }]]),
    run: { startedAt: NOW - 185_000, endedAt: NOW },
  };
}

/** A repository with a clean index, no upstream distance and no diff. */
export const GIT_QUIET: GitInfo = {
  ...GIT,
  staged: 0,
  modified: 0,
  untracked: 0,
  ahead: 0,
  added: 0,
  removed: 0,
};

export const STATUSES = new Map([
  ['mcp', '⬡ 2'],
  ['checkpoint', '⎌ 3'],
]);

const ESC = String.fromCodePoint(27);
const CODES: Readonly<Record<string, number>> = {
  accent: 34,
  success: 32,
  error: 31,
  warning: 33,
  muted: 37,
  dim: 90,
};

/** A painter that emits real ANSI codes, so the width helpers are exercised. */
export const ansiPaint = makePainter({
  fg: (color, text) => `${ESC}[${String(CODES[color] ?? 0)}m${text}${ESC}[0m`,
});

export const plainPaint = makePainter({ fg: (_color, text) => text });

export function render(state: StatusState, width: number, plain = true): string[] {
  const lines = buildLines(
    { state, width, now: NOW, statuses: STATUSES },
    plain ? plainPaint : ansiPaint,
  );
  return layout(lines, width, PI_TUI_MEASURE);
}

/** Width at which `marker` first disappears from line `line`, scanning down from `from`. */
export function firstGoneAt(marker: string, line: 0 | 1, from: number): number {
  for (let width = from; width >= 20; width -= 1) {
    if (!(render(fullState(), width)[line] ?? '').includes(marker)) {
      return width;
    }
  }
  return 0;
}

/** The rendered stopwatch item for a run, painted with ANSI codes. */
export function stopwatchText(base: StatusState, run: StatusState['run']): string {
  const [, line2] = buildLines(
    { state: { ...base, run }, width: 200, now: NOW, statuses: STATUSES },
    ansiPaint,
  );
  return line2.right.find((item) => item.id === 'stopwatch')?.text ?? '';
}

/** One rendered line, or an empty string when the index is out of range. */
export function lineAt(state: StatusState, width: number, index: 0 | 1): string {
  return render(state, width)[index] ?? '';
}
