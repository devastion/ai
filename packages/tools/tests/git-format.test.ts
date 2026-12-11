import { describe, expect, it } from 'vite-plus/test';
import { cap, statusText } from '../src/git/format.ts';

describe('cap', () => {
  it('returns short output unchanged', () => {
    expect(cap('a\nb', { maxOutputBytes: 1000, maxLines: 10 }, 'hint')).toBe(
      'a\nb',
    );
  });

  it('cuts by lines and says how many were left out', () => {
    const text = Array.from({ length: 5 }, (_, i) => `line ${i}`).join('\n');
    const out = cap(text, { maxOutputBytes: 1000, maxLines: 2 }, 'narrow it');
    expect(out.startsWith('line 0\nline 1\n')).toBe(true);
    expect(out).toContain('3 more line(s)');
    expect(out).toContain('narrow it');
  });

  it('cuts by bytes', () => {
    const out = cap(
      'x'.repeat(100),
      { maxOutputBytes: 10, maxLines: 10 },
      'hint',
    );
    expect(out.length).toBeLessThan(100);
    expect(out).toContain('output cut');
  });
});

describe('statusText', () => {
  it('describes a clean branch with its upstream', () => {
    expect(
      statusText(
        {
          head: 'abc',
          branch: 'main',
          upstream: 'origin/main',
          ahead: 1,
          behind: 0,
          staged: [],
          unstaged: [],
          untracked: [],
          conflicted: [],
        },
        undefined,
        undefined,
      ),
    ).toBe(
      'branch main (upstream origin/main, ahead 1, behind 0)\nworking tree clean',
    );
  });

  it('lists staged, unstaged and untracked files with their letters', () => {
    const text = statusText(
      {
        head: undefined,
        branch: undefined,
        upstream: undefined,
        ahead: 0,
        behind: 0,
        staged: [{ path: 'a.ts', kind: 'added' }],
        unstaged: [{ path: 'b.ts', kind: 'modified' }],
        untracked: ['c.ts'],
        conflicted: [],
      },
      'task x',
      undefined,
    );
    expect(text).toBe(
      'detached at (no commit)\ntask x\nstaged (1):\n  A a.ts\nunstaged (1):\n  M b.ts\nuntracked (1):\n  ? c.ts',
    );
  });
});
