import { describe, expect, it } from 'vitest';

import { buildInput, collectFiles } from '../src/input.ts';
import type { AgentMessage } from '../src/input.ts';
import { assistant, compaction, user } from './fake-pi.ts';

function serialize(message: AgentMessage): string {
  const content: unknown = 'content' in message ? message.content : '';
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return `${message.role}: ${text}`;
}

describe('collectFiles', () => {
  it('splits read from modified and removes modified from read', () => {
    const files = collectFiles([
      user('go'),
      assistant('ok', [
        ['read', 'a.ts'],
        ['edit', 'b.ts'],
        ['write', 'c.ts'],
        ['read', 'b.ts'],
        ['bash', 'ignored.ts'],
      ]),
    ]);

    expect(files).toStrictEqual({ filesRead: ['a.ts'], filesModified: ['b.ts', 'c.ts'] });
  });

  it('merges the latest compaction details and tags', () => {
    const files = collectFiles([
      compaction('old', { modifiedFiles: ['gone.ts'] }),
      compaction('<read-files>\nr.ts\n</read-files>\n<modified-files>\nm.ts\n</modified-files>', {
        modifiedFiles: ['x.ts'],
        readFiles: ['y.ts'],
      }),
      assistant('ok', [['read', 'a.ts']]),
    ]);

    expect(files.filesModified).toStrictEqual(['x.ts', 'm.ts']);
    expect(files.filesRead).toStrictEqual(['a.ts', 'y.ts', 'r.ts']);
  });
});

describe('buildInput', () => {
  it('joins everything under the limit and counts assistant messages', () => {
    const input = buildInput([user('q'), assistant('a'), assistant('b')], {
      serialize,
      maxInputTokens: 1000,
    });

    expect(input.assistantMessages).toBe(2);
    expect(input.conversation).not.toContain('omitted');
  });

  it('keeps the first user message, the summary and the newest entries when over the limit', () => {
    const entries = [
      user('first'),
      assistant('a'.repeat(400)),
      compaction('SUMMARY'),
      assistant('b'.repeat(400)),
      assistant('c'.repeat(400)),
      assistant('newest'),
    ];
    const input = buildInput(entries, { serialize, maxInputTokens: 60 });

    expect(input.conversation).toContain('user: first');
    expect(input.conversation).toContain('SUMMARY');
    expect(input.conversation).toContain('newest');
    expect(input.conversation).not.toContain('a'.repeat(400));
    expect(input.conversation).toContain('[… 1 earlier messages omitted …]');
    expect(input.conversation.indexOf('user: first')).toBeLessThan(input.conversation.indexOf('omitted'));
  });
});
