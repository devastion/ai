import { visibleWidth } from '@earendil-works/pi-tui';
import { describe, expect, it } from 'vite-plus/test';
import { renderBanner } from '../src/layout.ts';
import type { BannerPaint } from '../src/layout.ts';
import { blockLetters } from '../src/letters.ts';
import { detailRows } from '../src/rows.ts';

const paint: BannerPaint = {
  block: (line) => line,
  plain: (title) => `*${title}*`,
};

describe('blockLetters', () => {
  it('draws every supported character with rows of equal width', () => {
    const supported = 'abcdefghijklmnopqrstuvwxyz0123456789-';
    for (const char of supported) {
      const rows = blockLetters(char);
      expect(rows, char).toHaveLength(4);
      expect(new Set(rows?.map(visibleWidth)).size, char).toBe(1);
    }
  });

  it('refuses titles with unsupported characters', () => {
    expect(blockLetters('my agent')).toBeUndefined();
    expect(blockLetters('agent_x')).toBeUndefined();
    expect(blockLetters('')).toBeUndefined();
  });
});

describe('renderBanner', () => {
  it('centers the block letters when the width allows', () => {
    const blocks = blockLetters('agent') ?? [];
    const width = visibleWidth(blocks[0] ?? '') + 10;
    const lines = renderBanner('agent', [], width, paint);
    expect(lines.slice(0, 4)).toEqual(blocks.map((line) => `     ${line}`));
  });

  it('falls back to plain text when the width is too narrow', () => {
    const lines = renderBanner('agent', [], 12, paint);
    expect(lines[0]).toBe('  *agent*');
  });

  it('falls back to plain text for unsupported characters', () => {
    const lines = renderBanner('my agent', [], 80, paint);
    expect(lines[0]?.trim()).toBe('*my agent*');
  });

  it('joins a row that fits and wraps one that does not', () => {
    const rows = [
      ['one', 'two'],
      ['a'.repeat(20), 'b'.repeat(20)],
    ];
    const lines = renderBanner('my agent', rows, 30, paint);
    expect(lines.slice(2)).toEqual([
      `${' '.repeat(10)}one    two`,
      `${' '.repeat(5)}${'a'.repeat(20)}`,
      `${' '.repeat(5)}${'b'.repeat(20)}`,
      '',
    ]);
  });

  it('skips empty rows and renders nothing at zero width', () => {
    expect(renderBanner('agent', [[], ['x']], 0, paint)).toEqual([]);
    const lines = renderBanner('agent', [[], ['x']], 1, paint);
    expect(lines).toHaveLength(4);
    expect(lines.slice(1)).toEqual(['', 'x', '']);
  });
});

describe('detailRows', () => {
  const facts = {
    os: 'macOS 26.1',
    arch: 'arm64',
    editor: 'Neovim',
    project: 'ai',
    branch: 'main',
    model: 'anthropic/claude-opus-5-5 · medium',
  };
  const theme = { fg: (_color: string, text: string) => text };
  const everything = { nerdFont: true, project: true, model: true };
  const glyph = /[\u{e000}-\u{f8ff}]/u;

  it('shows the host row and the session row with icons', () => {
    const rows = detailRows(facts, everything, theme);
    expect(rows[0]?.[0]).toBe('\u{f179} macOS 26.1 · arm64');
    expect(rows[1]).toEqual([
      '\u{f07b} ai  \u{e725} main',
      '\u{f0e7} anthropic/claude-opus-5-5 · medium',
    ]);
  });

  it('shows no glyphs without a Nerd Font', () => {
    const rows = detailRows(facts, { ...everything, nerdFont: false }, theme);
    expect(rows.flat().some((field) => glyph.test(field))).toBe(false);
    expect(rows[1]?.[0]).toBe('ai  main');
  });

  it('leaves out the project and model when they are off', () => {
    const rows = detailRows(
      { ...facts, branch: '' },
      { nerdFont: false, project: false, model: false },
      theme,
    );
    expect(rows[0]).toHaveLength(3);
    expect(rows[1]).toEqual([]);
  });
});
