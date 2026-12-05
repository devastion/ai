/* oxlint-disable require-await, no-useless-promise-resolve-reject, consistent-function-scoping -- test doubles mirror pi's async, callback-heavy types */
import { describe, expect, it } from 'vitest';

import { createTierReader, parseAgentTier } from '../src/agents.ts';
import type { AgentFs } from '../src/agents.ts';

const ALIASES = { opus: 'strong', haiku: 'cheap' } as const;

describe('parseAgentTier', () => {
  it('reads tier, which wins over a model alias', () => {
    expect(parseAgentTier("---\nname: x\ntier: 'mid'\nmodel: haiku\n---\nbody", ALIASES)).toBe('mid');
  });

  it('maps a model alias', () => {
    expect(parseAgentTier('---\nmodel: haiku\n---\n', ALIASES)).toBe('cheap');
  });

  it('ignores an exact provider/id and a file without frontmatter', () => {
    expect(parseAgentTier('---\nmodel: anthropic/claude-opus-5-5\n---\n', ALIASES)).toBeUndefined();
    expect(parseAgentTier('no frontmatter', ALIASES)).toBeUndefined();
  });
});

describe('createTierReader', () => {
  function fakeFs(files: Map<string, { mtime: number; text: string }>, reads: string[]): AgentFs {
    return {
      mtime: async (path) => Promise.resolve(files.get(path)?.mtime ?? 0),
      read: async (path) => {
        reads.push(path);
        return Promise.resolve(files.get(path)?.text ?? '');
      },
    };
  }

  it('prefers the first directory, caches by mtime and re-reads an edited file', async () => {
    const files = new Map([
      ['/p/scout.md', { mtime: 1, text: '---\ntier: cheap\n---' }],
      ['/g/scout.md', { mtime: 1, text: '---\ntier: strong\n---' }],
    ]);
    const reads: string[] = [];
    const read = createTierReader({ dirs: () => ['/p', '/g'], aliases: () => ALIASES, fs: fakeFs(files, reads) });

    await expect(read('scout')).resolves.toBe('cheap');
    await expect(read('scout')).resolves.toBe('cheap');
    expect(reads).toStrictEqual(['/p/scout.md']);

    files.set('/p/scout.md', { mtime: 2, text: '---\ntier: mid\n---' });

    await expect(read('scout')).resolves.toBe('mid');
  });

  it('returns undefined for an unknown or malformed agent name', async () => {
    const read = createTierReader({ dirs: () => ['/g'], aliases: () => ALIASES, fs: fakeFs(new Map(), []) });

    await expect(read('nope')).resolves.toBeUndefined();
    await expect(read('../etc/passwd')).resolves.toBeUndefined();
  });
});
