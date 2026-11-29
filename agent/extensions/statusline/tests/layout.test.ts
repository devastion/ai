import { describe, expect, it } from 'vitest';

import { PI_TUI_MEASURE } from '../src/footer.ts';
import { buildLines } from '../src/items.ts';
import { layout } from '../src/layout.ts';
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

  it('shows an unknown context as ? and hides the context item without a window', () => {
    const unknown: StatusState = { ...fullState(), context: { used: undefined, window: 200_000, reserve: 16_384 } };
    expect(render(unknown, WIDE)[1]).toContain('?/200k');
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
      { state: fullState(), width: WIDE, now: NOW, statuses: new Map([['subagents', 'x']]) },
      plainPaint,
    );
    expect(layout(lines, WIDE, PI_TUI_MEASURE)[1]).not.toContain('x');
  });
});
