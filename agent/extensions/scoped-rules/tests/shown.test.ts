import { describe, expect, it } from 'vitest';

import { rebuildShown, SHOWN_ENTRY } from '../src/shown.ts';

function result(text: string): unknown {
  return { type: 'message', message: { role: 'toolResult', content: [{ type: 'text', text }] } };
}

const BLOCK = '<rules file="sql.md" applies-to="**/*.sql">\nbody\n</rules>';

describe('rebuildShown', () => {
  it('finds markers in tool results', () => {
    expect(rebuildShown([result(`ok\n${BLOCK}`)])).toStrictEqual(new Set(['sql.md']));
  });

  it('finds several markers in one result', () => {
    const text = `${BLOCK}\n<rules file="gen.md" applies-to="gen/**">x</rules>`;
    expect(rebuildShown([result(text)])).toStrictEqual(new Set(['sql.md', 'gen.md']));
  });

  it('reads the entries that record a block reason', () => {
    const entry = { type: 'custom', customType: SHOWN_ENTRY, data: { files: ['sql.md', 3] } };
    expect(rebuildShown([entry])).toStrictEqual(new Set(['sql.md']));
  });

  it('ignores other entries, other custom types and non-result messages', () => {
    const branch = [
      { type: 'custom', customType: 'other', data: { files: ['a.md'] } },
      { type: 'message', message: { role: 'user', content: BLOCK } },
      { type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: BLOCK }] } },
      'junk',
      undefined,
    ];
    expect(rebuildShown(branch)).toStrictEqual(new Set());
  });

  it('forgets everything before the latest compaction', () => {
    const branch = [
      result(BLOCK),
      { type: 'compaction', summary: 's' },
      result('<rules file="gen.md" applies-to="x">y</rules>'),
      { type: 'compaction', summary: 's2' },
      { type: 'custom', customType: SHOWN_ENTRY, data: { files: ['late.md'] } },
    ];
    expect(rebuildShown(branch)).toStrictEqual(new Set(['late.md']));
  });

  it('is empty for an empty branch', () => {
    expect(rebuildShown([])).toStrictEqual(new Set());
  });
});
