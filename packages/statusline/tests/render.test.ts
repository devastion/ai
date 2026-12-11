import { describe, expect, it } from 'vite-plus/test';
import { visibleWidth } from '@earendil-works/pi-tui';
import { UNICODE } from '../src/glyphs.ts';
import { location, statuslineRows } from '../src/render.ts';
import type { StatuslineState } from '../src/render.ts';

const theme = { fg: (_color: string, text: string) => text };

const state: StatuslineState = {
  cwd: '/work/ai/packages/vim',
  repo: {
    root: '/work/ai',
    dirty: { staged: 1, modified: 2, untracked: 3 },
    operation: undefined,
  },
  task: undefined,
  sessionName: 'refactor',
  branch: 'main',
  model: 'claude-opus',
  thinking: 'medium',
  contextPercent: 42,
  compactAt: undefined,
  usage: { input: 12_345, output: 678, cost: 0.42, promptCost: 0.42 },
  turn: undefined,
  statuses: new Map([
    ['plan-mode', '⏸ plan'],
    ['alpha', 'a\nb'],
  ]),
};

function rows(width: number): Array<string> {
  return statuslineRows(state, theme, width, UNICODE);
}

describe('location', () => {
  it('names the repo and the path inside it, or the full path outside', () => {
    expect(location('/work/ai/packages/vim', '/work/ai')).toBe(
      'ai/packages/vim',
    );
    expect(location('/work/ai', '/work/ai')).toBe('ai');
    expect(location('/work/other', '/work/ai')).toBe('/work/other');
    expect(location('/work/ai', undefined)).toBe('/work/ai');
  });
});

describe('statuslineRows', () => {
  it('shows every detail when the terminal is wide', () => {
    const [where, usage, statuses] = rows(120);
    expect(where).toContain('ai/packages/vim  refactor  ⎇ main +1 ~2 ?3');
    expect(where).toContain('claude-opus · medium');
    expect(usage).toContain('ctx ███░░░░░ 42%');
    expect(usage).toContain('↑12k ↓678  $0.42');
    expect(statuses).toBe(' a b · ⏸ plan');
  });

  it('drops tokens before the context bar, then the directory path', () => {
    const [where, usage] = rows(34);
    expect(usage).toContain('ctx ███░░░░░ 42%');
    expect(usage).toContain('$0.42');
    expect(usage).not.toContain('↑');
    expect(where).not.toContain('ai/packages/vim');
    expect(where).toContain('⎇ main');
  });

  it('never renders wider than the terminal', () => {
    for (const width of [10, 20, 30, 50, 80]) {
      for (const row of rows(width)) {
        expect(visibleWidth(row)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('leaves out the status row when no extension posted a status', () => {
    expect(
      statuslineRows({ ...state, statuses: new Map() }, theme, 80, UNICODE),
    ).toHaveLength(2);
  });
});
