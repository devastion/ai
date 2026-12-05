import { describe, expect, it } from 'vitest';

import { PI_TUI_MEASURE } from '../src/footer.ts';
import { buildLines } from '../src/items.ts';
import { layout } from '../src/layout.ts';
import type { RateLimit } from '../src/ratelimit.ts';
import type { StatusState } from '../src/store.ts';
import { GIT_QUIET, NOW, firstGoneAt, fullState, lineAt, plainPaint, render, stopwatchText } from './fixtures.ts';

const WIDE = 200;

describe('layout at width 200', () => {
  it('shows every item on both lines', () => {
    const [line1 = '', line2 = ''] = render(fullState(), WIDE);
    for (const part of [
      '~/src/app',
      'on ⎇ main',
      '[+2 !3 ?1 ⇡1]',
      '+120 -14',
      '◆ harnessing-pi',
      '✎ auth-refactor',
      '◈ claude-opus-5-5',
      '✦ high',
    ]) {
      expect(line1).toContain(part);
    }
    for (const part of ['42k/200k', 'cache 81%', '◎ $0.42', '◔ 5h 37% 1h 20m', '⏱ 3m 05s', '⎌ 3 ⬡ 2']) {
      expect(line2).toContain(part);
    }
  });

  it('keeps the model and thinking level at the right edge', () => {
    const [line1 = ''] = render(fullState(), WIDE);

    expect(line1.slice(-24)).toBe('◈ claude-opus-5-5 ✦ high');
  });
});

describe('drop order', () => {
  it('drops statuses first, then stopwatch, rate limit, skills, session name and diff', () => {
    const order = [
      firstGoneAt('⬡ 2', 1, WIDE),
      firstGoneAt('⏱', 1, WIDE),
      firstGoneAt('◔', 1, WIDE),
      firstGoneAt('◆', 0, WIDE),
      firstGoneAt('✎', 0, WIDE),
      firstGoneAt('+120', 0, WIDE),
    ];
    // Line 2 drops statuses, then the stopwatch, then the rate limit. Line 1 drops skills, name and diff.
    const [statuses = 0, stopwatch = 0, rate = 0, skills = 0, name = 0, diff = 0] = order;

    expect([statuses > stopwatch, stopwatch > rate, skills > name, name > diff]).toStrictEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it('keeps stopwatch while only statuses are gone', () => {
    const width = firstGoneAt('⬡ 2', 1, WIDE);
    const [, line2 = ''] = render(fullState(), width);

    expect(line2).toContain('⏱ 3m 05s');
    expect(line2).not.toContain('⎌ 3');
  });
});

describe('width 50', () => {
  it('keeps only the never-dropped items and truncates the left group with …', () => {
    const [line1 = '', line2 = ''] = render(fullState(), 50);
    for (const gone of ['◆', '✎', '+120', '⏱', '◔', '⎌']) {
      expect(line1 + line2).not.toContain(gone);
    }

    expect(line1).toContain('…');
    expect(line1.slice(-6)).toBe('✦ high');
    expect(line2).toContain('cache 81%');
    expect(line2).toContain('◎ $0.42');
  });
});

describe('no overflow', () => {
  it.each([0, 1, 5, 20, 40, 60, 80, 100, 120, 200, 300])('keeps both lines within %d columns', (width) => {
    for (const plain of [true, false]) {
      for (const line of render(fullState(), width, plain)) {
        expect(PI_TUI_MEASURE.width(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('measures styled text by visible width', () => {
    const [styled = ''] = render(fullState(), 100, false);
    const [plain = ''] = render(fullState(), 100, true);

    expect(styled.length).toBeGreaterThan(plain.length);
    expect(PI_TUI_MEASURE.width(styled)).toBe(PI_TUI_MEASURE.width(plain));
  });
});

describe('items', () => {
  it('hides the thinking item when the level is off', () => {
    const [line1 = ''] = render({ ...fullState(), thinking: 'off' }, WIDE);

    expect(line1).not.toContain('✦');
  });

  it('hides git items outside a repository and badges when all are zero', () => {
    const outside = lineAt({ ...fullState(), git: undefined }, WIDE, 0);

    expect(outside).not.toContain('⎇');
    expect(outside).not.toContain('+120');

    const clean = lineAt({ ...fullState(), git: GIT_QUIET }, WIDE, 0);

    expect(clean).toContain('on ⎇ main');
    expect(clean).not.toContain('[');
  });

  it('shows the branch token totals before the cost', () => {
    expect(render(fullState(), WIDE)[1]).toContain('↑12k ↓3.4k ◎ $0.42');
  });

  it('shows at most maxSkills names and a +N tail', () => {
    const state: StatusState = {
      ...fullState(),
      skills: ['a', 'b', 'c', 'd', 'e'].map((name) => `/repo/.agents/skills/${name}/SKILL.md`),
    };

    expect(render(state, WIDE)[0]).toContain('◆ a, b, c +2');
  });

  it('renders the thin context track and omits the marker when compaction is off', () => {
    const state = fullState();

    expect(lineAt(state, WIDE, 1)).toContain('ctx ━━━───────────│─ 21% 42k/200k');
    expect(lineAt({ ...state, context: { used: 42_000, window: 200_000, reserve: undefined } }, WIDE, 1)).toContain(
      'ctx ━━━───────────── 21% 42k/200k',
    );
  });

  it('shows an unknown context as ? and hides the context item without a window', () => {
    const unknown: StatusState = { ...fullState(), context: { used: undefined, window: 200_000, reserve: 16_384 } };

    expect(render(unknown, WIDE)[1]).toContain('ctx ──────────────│─ ?/200k');
    expect(render({ ...fullState(), context: undefined }, WIDE)[1]).not.toContain('/200k');
  });

  it('hides cost at 0, the rate limit of another provider and the stopwatch before a run', () => {
    const state: StatusState = {
      ...fullState(),
      cost: 0,
      tokens: { input: 0, output: 0 },
      model: { name: 'm', provider: 'openai' },
      run: undefined,
      cache: undefined,
    };
    const line2 = lineAt(state, WIDE, 1);
    for (const gone of ['◎', '↑', '◔', '⏱', 'cache']) {
      expect(line2).not.toContain(gone);
    }
  });

  it('colours the stopwatch accent while running, dim after, warning past the limit', () => {
    const base = fullState();
    const esc = String.fromCodePoint(27);

    expect(stopwatchText(base, { startedAt: NOW - 5000, endedAt: undefined })).toContain(`${esc}[34m`);
    expect(stopwatchText(base, { startedAt: NOW - 5000, endedAt: NOW })).toContain(`${esc}[90m`);
    expect(stopwatchText(base, { startedAt: NOW - 400_000, endedAt: undefined })).toContain(`${esc}[33m`);
    expect(stopwatchText(base, { startedAt: NOW - 400_000, endedAt: NOW })).toContain(`${esc}[33m`);
  });

  it('hides the statuses group when every status is hidden', () => {
    const lines = buildLines(
      { state: fullState(), width: WIDE, now: NOW, statuses: new Map([['subagents', 'hidden-status']]) },
      plainPaint,
    );

    expect(layout(lines, WIDE, PI_TUI_MEASURE)[1]).not.toContain('hidden-status');
  });
});

const HOUR = 3_600_000;

function codexState(windows: readonly RateLimit[]): StatusState {
  return {
    ...fullState(),
    model: { name: 'gpt-5.5', provider: 'openai-codex' },
    rateLimits: new Map([['openai-codex', windows]]),
  };
}

/** Width at which `marker` first disappears from line 2 of `state`. */
function goneAt(state: StatusState, marker: string): number {
  for (let width = WIDE; width >= 20; width -= 1) {
    if (!lineAt(state, width, 1).includes(marker)) {
      return width;
    }
  }
  return 0;
}

describe('rate limit windows', () => {
  const BOTH = codexState([
    { label: '5h', usedPct: 82, resetAt: NOW + 2 * HOUR, expiresAtReset: true },
    { label: '7d', usedPct: 40, resetAt: NOW + 75 * HOUR, expiresAtReset: true },
  ]);

  it('shows both Codex windows, most used first, each with its own countdown', () => {
    expect(lineAt(BOTH, WIDE, 1)).toContain('◔ 5h 82% 2h 0m · 7d 40% 3d 3h');

    const flipped = codexState([
      { label: '5h', usedPct: 10, resetAt: NOW + 2 * HOUR, expiresAtReset: true },
      { label: '7d', usedPct: 91, expiresAtReset: true },
    ]);

    expect(lineAt(flipped, WIDE, 1)).toContain('◔ 7d 91% · 5h 10% 2h 0m');
  });

  it('drops the less used window before the most used one on a narrow line', () => {
    const extraGone = goneAt(BOTH, '7d');
    const rateGone = goneAt(BOTH, '◔');

    expect([extraGone > rateGone, rateGone > 0]).toStrictEqual([true, true]);
    expect(lineAt(BOTH, extraGone, 1)).toContain('◔ 5h 82% 2h 0m');
  });

  it('drops the extra window before statuses, stopwatch and tokens', () => {
    const extraGone = goneAt(BOTH, '7d');
    const line = lineAt(BOTH, extraGone, 1);

    expect(['⬡ 2', '⏱ 3m 05s', '↑12k'].map((part) => line.includes(part))).toStrictEqual([true, true, true]);
    expect(goneAt(BOTH, '⬡ 2')).toBeLessThan(extraGone);
  });

  it('hides a Codex window once its reset has passed and keeps the other', () => {
    const state = codexState([
      { label: '5h', usedPct: 82, resetAt: NOW - 1000, expiresAtReset: true },
      { label: '7d', usedPct: 40, resetAt: NOW + 75 * HOUR, expiresAtReset: true },
    ]);
    const line = lineAt(state, WIDE, 1);

    expect([line.includes('5h'), line.includes('◔ 7d 40% 3d 3h')]).toStrictEqual([false, true]);
  });

  it('hides the item when every Codex window has reset', () => {
    const state = codexState([{ label: '5h', usedPct: 82, resetAt: NOW, expiresAtReset: true }]);

    expect(lineAt(state, WIDE, 1)).not.toContain('◔');
  });

  it('keeps a past Anthropic window without a countdown', () => {
    const state: StatusState = {
      ...fullState(),
      rateLimits: new Map([['anthropic', [{ label: '5h', usedPct: 37, resetAt: NOW - 1000 }]]]),
    };
    const line = lineAt(state, WIDE, 1);

    expect(line).toContain('◔ 5h 37% ⏱');
  });
});
