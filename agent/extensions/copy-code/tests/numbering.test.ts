import { describe, expect, it } from 'vitest';

import { numberBranch } from '../src/numbering.ts';
import { entry, fenced, textMessage } from './fake-pi.ts';

function user(id: string, text: string): ReturnType<typeof entry> {
  return entry(id, { role: 'user', content: [{ type: 'text', text }] });
}

describe('numberBranch', () => {
  it('numbers assistant blocks across entries and ignores user messages', () => {
    const a = `${fenced('ts', 'a')}\n\n${fenced('sh', 'b')}`;
    const c = fenced('', 'c');
    const result = numberBranch(
      [entry('1', textMessage(a)), user('2', fenced('x', 'user')), entry('3', textMessage(c))],
      [],
    );

    expect(result.blocks).toStrictEqual([
      { number: 1, lang: 'ts', code: 'a' },
      { number: 2, lang: 'sh', code: 'b' },
      { number: 3, lang: '', code: 'c' },
    ]);
    expect(result.firstByText.get(c)).toBe(3);
    expect(result.firstByMessage.get('3')?.get(c)).toBe(3);
  });

  it('keys each text part of a message by its own first number', () => {
    const one = fenced('a', '1');
    const two = `${fenced('b', '2')}\n\n${fenced('c', '3')}`;
    const result = numberBranch([entry('1', textMessage(one, 'prose', two))], []);

    expect([result.firstByText.get(one), result.firstByText.get(two)]).toStrictEqual([1, 2]);
  });

  it('ignores thinking parts, tool results and non-message entries', () => {
    const result = numberBranch(
      [
        entry('1', { role: 'assistant', content: [{ type: 'thinking', thinking: fenced('x', 'no') }] }),
        entry('2', { role: 'toolResult', content: [{ type: 'text', text: fenced('x', 'no') }] }),
        { type: 'compaction', id: '3', summary: fenced('x', 'no') },
        'junk',
      ],
      [],
    );

    expect(result.blocks).toStrictEqual([]);
  });

  it('keeps the first occurrence of identical texts', () => {
    const text = fenced('a', '1');
    const result = numberBranch([entry('1', textMessage(text)), entry('2', textMessage(text))], []);

    expect([result.blocks.length, result.firstByText.get(text)]).toStrictEqual([2, 1]);
  });

  it('appends pending texts until the branch contains them', () => {
    const text = fenced('a', '1');
    const base = entry('1', textMessage(fenced('z', '0')));
    const before = numberBranch([base], [text]);

    expect(before.blocks.map((block) => block.number)).toStrictEqual([1, 2]);
    expect(before.unsaved).toStrictEqual([text]);

    const saved = entry('2', textMessage(text));
    const after = numberBranch([base, saved], [text]);

    expect(after.blocks).toHaveLength(2);
    expect(after.unsaved).toStrictEqual([]);
  });
});
