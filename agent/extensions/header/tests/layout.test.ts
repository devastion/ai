/* oxlint-disable eslint/func-style, vitest/prefer-strict-equal -- test doubles and assertions favour readable cases over these style rules */
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vitest';

import { buildLines } from '../src/layout.ts';
import type { LayoutInput, View } from '../src/layout.ts';
import { initialState } from '../src/store.ts';
import type { HeaderState } from '../src/store.ts';
import { fakeTheme } from './fake-pi.ts';

const measure = {
  width: visibleWidth,
  truncate: (text: string, max: number) => truncateToWidth(text, max),
};
const view: View = { theme: fakeTheme(), measure };
const ESC = '\u001B';
const strip = (text: string): string => text.replaceAll(new RegExp(`${ESC}\\[[0-9;]*m`, 'gu'), '');

const FULL: HeaderState = {
  ...initialState(),
  os: { icon: 'O', label: 'macOS 15.1' },
  editor: { icon: 'E', label: 'NeoVim' },
  piBolt: { icon: 'P', label: 'Pi-Bolt 1.3.2' },
};

function lines(state: HeaderState, width: number, theme = view.theme): string[] {
  const input: LayoutInput = { state, version: '1.7.0' };
  return buildLines(input, width, { theme, measure });
}

describe('layout', () => {
  it('shows 6 lines while detection is pending', () => {
    const out = lines(initialState(), 120);

    expect(out).toHaveLength(6);
    expect(out.map((line) => strip(line).trim())).toEqual([
      '',
      '██▄ █▀▀ █ █ ▄▀█ █▀▀ ▀█▀ █ █▀█ █▄ █',
      '█▄▀ ██▄ ▀▄▀ █▀█ ▄██  █  █ █▄█ █ ▀█',
      '',
      'agent v1.7.0',
      '',
    ]);
  });

  it('adds a centred environment line when detected', () => {
    const out = lines(FULL, 120);

    expect(out).toHaveLength(8);

    const env = strip(out[6] ?? '');

    expect(env.trim()).toBe('O macOS 15.1  E NeoVim  P Pi-Bolt 1.3.2');
    expect(env.length - env.trimStart().length).toBe(Math.floor((120 - env.trim().length) / 2));
  });

  it('omits missing parts and keeps the order', () => {
    const out = lines({ ...FULL, os: undefined }, 120);

    expect(strip(out[6] ?? '').trim()).toBe('E NeoVim  P Pi-Bolt 1.3.2');
  });

  it('replaces the logo with the truncated info line on a narrow terminal', () => {
    const out = lines(FULL, 30);

    expect(out.map((line) => strip(line).trim())).toContain('agent v1.7.0');
    expect(out.some((line) => strip(line).includes('█'))).toBe(false);

    const tiny = lines(initialState(), 8);

    expect(visibleWidth(tiny[1] ?? '')).toBeLessThanOrEqual(8);
  });

  it('keeps complete environment parts that fit in order', () => {
    const state = { ...FULL, os: { icon: 'O', label: 'x'.repeat(40) } };
    const out = lines(state, 40);

    expect(strip(out[6] ?? '').trim()).toBe('E NeoVim  P Pi-Bolt 1.3.2');
  });

  it('truncates a long version even when the logo fits', () => {
    const input = { state: initialState(), version: '1.8.0-dev.20261204+abcdef123456' };
    for (const width of [1, 34, 35, 40]) {
      for (const line of buildLines(input, width, view)) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('removes controls from dynamic text before applying theme styling', () => {
    const state = { ...FULL, os: { icon: 'O', label: 'macOS\n15\r\u001B[31m\u2028\u202E' } };
    const out = buildLines({ state, version: '1\n2\u001B[0m' }, 120, view);
    const visible = out.map((line) => strip(line)).join('\n');

    expect(visible).toContain('macOS 15  [31m  ');
    expect(visible).toContain('agent v1 2 [0m');
    expect(out[6]).toContain(`${ESC}[38;2;0;255;0m`);
    expect(out.every((line) => !/[\r\n]/u.test(line))).toStrictEqual(true);
  });

  it('hides the environment line while ssh is active', () => {
    const out = lines({ ...FULL, ssh: 'active' }, 120);

    expect(out).toHaveLength(6);
  });

  it('never exceeds the width', () => {
    for (const width of [1, 10, 30, 34, 35, 45, 80, 200]) {
      for (const state of [initialState(), FULL]) {
        for (const line of lines(state, width)) {
          expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  it('shows the label alone without a version', () => {
    const out = buildLines({ state: initialState(), version: undefined }, 120, view);

    expect(strip(out[4] ?? '').trim()).toBe('agent');
  });

  it('colours the logo as a gradient on truecolor', () => {
    const row = lines(initialState(), 120)[1] ?? '';

    expect(row).toContain(`${ESC}[38;2;255;0;0m█`);
    expect(row).toContain(`${ESC}[38;2;0;0;255m`);
    expect(row).not.toContain(`m ${ESC}[39m`);
  });

  it('rounds the gradient to 256-colour indexes on a 256-colour terminal', () => {
    const row = lines(initialState(), 120, fakeTheme({}, '256color'))[1] ?? '';

    expect(row).toContain(`${ESC}[38;5;196m█`);
    expect(row).not.toContain('38;2;');
  });

  it('converts palette indexes from the theme into the gradient', () => {
    const theme = fakeTheme({ accent: `${ESC}[38;5;196m`, syntaxKeyword: `${ESC}[94m` });
    const row = lines(initialState(), 120, theme)[1] ?? '';

    expect(row).toContain(`${ESC}[38;2;255;0;0m█`);
    expect(row).toContain(`${ESC}[38;2;0;0;255m`);
  });

  it('draws the logo flat accent when theme colours are not RGB', () => {
    const theme = fakeTheme({ accent: `${ESC}[39m` });
    const row = lines(initialState(), 120, theme)[1] ?? '';

    expect(row).toContain(`${ESC}[39m██▄ █▀▀`);
    expect(row).not.toContain('38;2;');
  });
});
