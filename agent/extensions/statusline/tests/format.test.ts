import { describe, expect, it } from 'vitest';

import {
  barCells,
  contextBar,
  formatDuration,
  formatMoney,
  formatReset,
  formatTokens,
  orderStatuses,
  sanitizeStatus,
  shortenPath,
  thinkingTone,
  toneByCache,
  toneByCost,
  toneByUsage,
} from '../src/format.ts';

describe('shortenPath', () => {
  it('replaces the home directory with ~', () => {
    expect(shortenPath('/home/u/src/app', '/home/u', 40)).toBe('~/src/app');
    expect(shortenPath('/home/u', '/home/u', 40)).toBe('~');
  });

  it('does not treat a sibling directory as home', () => {
    expect(shortenPath('/home/user/x', '/home/u', 40)).toBe('/home/user/x');
  });

  it('keeps the last max-1 characters behind an ellipsis', () => {
    const shown = shortenPath(`/${'a'.repeat(59)}`, '/home/u', 40);
    expect(shown).toHaveLength(40);
    expect(shown[0]).toBe('…');
  });
});

describe('number and time formats', () => {
  it.each([
    [950, '950'],
    [4210, '4.2k'],
    [42_000, '42k'],
    [1_234_567, '1.2M'],
    [9999, '10k'],
    [999_999, '1.0M'],
  ])('formats %d tokens as %s', (count, expected) => {
    expect(formatTokens(count)).toBe(expected);
  });

  it.each([
    [9, '9s'],
    [185, '3m 05s'],
    [4800, '1h 20m'],
  ])('formats %d s as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });

  it.each([
    [45 * 60_000, '45m'],
    [80 * 60_000, '1h 20m'],
    [51 * 3_600_000, '2d 3h'],
  ])('formats a reset in %d ms as %s', (ms, expected) => {
    expect(formatReset(ms)).toBe(expected);
  });

  it('formats money with two decimals', () => {
    expect(formatMoney(0.4)).toBe('$0.40');
  });
});

describe('contextBar', () => {
  it('draws 2 filled cells and the compaction marker at cell 7', () => {
    const bar = contextBar({ used: 42_000, window: 200_000, reserve: 16_384, cells: 8 });
    expect(bar).toMatchObject({ filled: 2, marker: 7, tone: 'success', numbers: '42k/200k' });
    expect(bar.text).toBe('██░░░░░│');
  });

  it('is error past the compaction point', () => {
    expect(contextBar({ used: 190_000, window: 200_000, reserve: 16_384, cells: 8 }).tone).toBe('error');
  });

  it('is error past the compaction point even below 85% of the window', () => {
    expect(contextBar({ used: 150_000, window: 200_000, reserve: 80_000, cells: 8 }).tone).toBe('error');
  });

  it('draws an empty dim bar with ? for unknown usage', () => {
    const bar = contextBar({ used: undefined, window: 200_000, reserve: undefined, cells: 8 });
    expect(bar).toMatchObject({ text: '░░░░░░░░', numbers: '?/200k', tone: 'dim' });
  });

  it('draws no marker when compaction is off', () => {
    const bar = contextBar({ used: 100_000, window: 200_000, reserve: undefined, cells: 8 });
    expect(bar.marker).toBeUndefined();
    expect(bar.text).toBe('████░░░░');
  });

  it('sizes the bar from the terminal width within 8 and 16 cells', () => {
    expect([barCells(40), barCells(120), barCells(300)]).toStrictEqual([8, 10, 16]);
  });
});

describe('tones', () => {
  it('maps usage thresholds 60 and 85', () => {
    expect([toneByUsage(59), toneByUsage(60), toneByUsage(84), toneByUsage(85)]).toStrictEqual([
      'success',
      'warning',
      'warning',
      'error',
    ]);
  });

  it('maps cache thresholds 70 and 30', () => {
    expect([toneByCache(70), toneByCache(30), toneByCache(29)]).toStrictEqual(['success', 'warning', 'error']);
  });

  it('maps cost thresholds $1 and $5', () => {
    expect([toneByCost(0.99), toneByCost(1), toneByCost(5)]).toStrictEqual(['dim', 'warning', 'error']);
  });

  it('maps thinking levels, with accent for an unknown one', () => {
    const levels = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'turbo'].map((level) => thinkingTone(level));
    expect(levels).toStrictEqual(['dim', 'muted', 'accent', 'warning', 'error', 'error', 'accent']);
  });
});

describe('statuses', () => {
  it('orders checkpoint, mcp, then the rest, and hides listed ids', () => {
    const statuses = new Map([
      ['subagents', 'S'],
      ['mcp', 'M'],
      ['checkpoint', 'C'],
      ['zeta', 'Z'],
      ['alpha', 'A'],
    ]);
    expect(orderStatuses(statuses, ['subagents'])).toStrictEqual(['C', 'M', 'A', 'Z']);
  });

  it('keeps colour codes and strips other control characters', () => {
    const esc = String.fromCodePoint(27);
    const colored = `${esc}[31mred${esc}[0m`;
    expect(sanitizeStatus(`${colored}\n\tx${esc}[2Jy\u0007`)).toBe(`${colored}x[2Jy`);
  });

  it('skips statuses that are empty after cleaning', () => {
    expect(
      orderStatuses(
        new Map([
          ['a', '\n'],
          ['b', 'B'],
        ]),
        [],
      ),
    ).toStrictEqual(['B']);
  });
});
