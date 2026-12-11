import { describe, expect, it } from 'vite-plus/test';
import { parseDirtyCounts } from '../src/git.ts';

function porcelain(...entries: Array<string>): string {
  return `${entries.join('\0')}\0`;
}

describe('parseDirtyCounts', () => {
  it('counts staged, modified and untracked entries', () => {
    expect(
      parseDirtyCounts(
        porcelain('M  staged.ts', ' M modified.ts', 'MM both.ts', '?? new.ts'),
      ),
    ).toEqual({ staged: 2, modified: 2, untracked: 1 });
  });

  it('skips the original path of a rename so it is not counted as a file', () => {
    expect(
      parseDirtyCounts(
        porcelain('R  new-name.ts', 'old-name.ts', ' M other.ts'),
      ),
    ).toEqual({ staged: 1, modified: 1, untracked: 0 });
  });

  it('ignores ignored entries and empty output', () => {
    expect(parseDirtyCounts(porcelain('!! build/'))).toEqual({
      staged: 0,
      modified: 0,
      untracked: 0,
    });
    expect(parseDirtyCounts('')).toEqual({
      staged: 0,
      modified: 0,
      untracked: 0,
    });
  });
});
