import { describe, expect, it } from 'vitest';

import { formatRules, truncateBytes } from '../src/format.ts';
import type { RuleMatch } from '../src/format.ts';

function match(file: string, body: string, glob = '**/*.sql'): RuleMatch {
  return { file, body, glob };
}

describe('formatRules', () => {
  it('writes one block with the file and the glob', () => {
    const out = formatRules([match('sql.md', '- be reversible')]);

    expect(out.text).toBe('<rules file="sql.md" applies-to="**/*.sql">\n- be reversible\n</rules>');
    expect(out.files).toStrictEqual(['sql.md']);
  });

  it('keeps the order of the matches and separates the blocks', () => {
    const out = formatRules([match('a.md', 'A'), match('b.md', 'B')]);

    expect(out.files).toStrictEqual(['a.md', 'b.md']);
    expect(out.text.indexOf('a.md')).toBeLessThan(out.text.indexOf('b.md'));
    expect(out.text).toContain('</rules>\n<rules file="b.md"');
  });

  it('is empty without matches', () => {
    expect(formatRules([])).toStrictEqual({ text: '', files: [] });
  });

  it('caps three rules of about 10 KB at 8 KB in total, cutting the last', () => {
    const out = formatRules([
      match('a.md', 'a'.repeat(3400)),
      match('b.md', 'b'.repeat(3400)),
      match('c.md', 'c'.repeat(3400)),
    ]);

    expect(Buffer.byteLength(out.text)).toBeLessThanOrEqual(8192);
    expect(out.files).toStrictEqual(['a.md', 'b.md', 'c.md']);
    expect(out.text).toContain('[truncated]');
  });

  it('leaves out a rule that has no room, so it can show later', () => {
    const out = formatRules([match('a.md', 'a'.repeat(100)), match('b.md', 'b')], 150);

    expect(out.files).toStrictEqual(['a.md']);
    expect(out.text).not.toContain('b.md');
  });
});

describe('truncateBytes', () => {
  it('leaves short text alone', () => {
    expect(truncateBytes('abc', 3)).toBe('abc');
  });

  it('does not leave half a character', () => {
    expect(truncateBytes('aéé', 4)).toBe('aé');
  });
});
