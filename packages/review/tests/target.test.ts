import { describe, expect, it } from 'vite-plus/test';
import { defaultKind, parseArgs, targetSentence } from '../src/target.ts';

describe('parseArgs', () => {
  it('reads each target kind', () => {
    expect(parseArgs('uncommitted')).toEqual({
      target: { kind: 'uncommitted' },
    });
    expect(parseArgs('branch main')).toEqual({
      target: { kind: 'branch', base: 'main' },
    });
    expect(parseArgs('commit abc123')).toEqual({
      target: { kind: 'commit', sha: 'abc123' },
    });
    expect(parseArgs('pr 12')).toEqual({
      target: { kind: 'pr', number: 12 },
    });
  });

  it('reads a pull request URL with a suffix as its number', () => {
    expect(parseArgs('pr https://github.com/o/r/pull/12/files')).toEqual({
      target: { kind: 'pr', number: 12 },
    });
  });

  it('reads --extra in quotes, with = and in single quotes', () => {
    expect(parseArgs('uncommitted --extra "focus on error handling"')).toEqual({
      target: { kind: 'uncommitted' },
      extra: 'focus on error handling',
    });
    expect(parseArgs('--extra=focus')).toEqual({ extra: 'focus' });
    expect(parseArgs("--extra 'check tests'")).toEqual({
      extra: 'check tests',
    });
  });

  it('accepts no arguments', () => {
    expect(parseArgs('')).toEqual({});
  });

  it('lists the four targets for an unknown one', () => {
    expect(parseArgs('folder src')).toEqual({
      error: expect.stringMatching(/uncommitted.*branch.*commit.*pr/),
    });
  });
});

describe('defaultKind', () => {
  it('chooses uncommitted on a dirty tree', () => {
    expect(
      defaultKind({ dirty: true, branch: 'main', defaultBranch: 'main' }),
    ).toBe('uncommitted');
  });

  it('chooses the branch on another branch', () => {
    expect(
      defaultKind({
        dirty: false,
        branch: 'feature',
        defaultBranch: 'main',
      }),
    ).toBe('branch');
  });

  it('chooses a commit on the default branch and when detached', () => {
    expect(
      defaultKind({ dirty: false, branch: 'main', defaultBranch: 'main' }),
    ).toBe('commit');
    expect(
      defaultKind({ dirty: false, branch: null, defaultBranch: 'main' }),
    ).toBe('commit');
  });
});

describe('targetSentence', () => {
  it('names the uncommitted changes and their git command', () => {
    expect(targetSentence({ kind: 'uncommitted' }, {})).toBe(
      'Review the uncommitted changes (staged, unstaged and untracked) against HEAD: git diff HEAD, plus git status for untracked files.',
    );
  });

  it('names the branch, its merge base and the diff', () => {
    expect(
      targetSentence({ kind: 'branch', base: 'main' }, { mergeBase: 'abc123' }),
    ).toBe(
      'Review this branch against main from merge base abc123: git diff abc123.',
    );
  });

  it('names the commit, its title and git show', () => {
    expect(
      targetSentence(
        { kind: 'commit', sha: 'abc123' },
        { title: 'Fix the parser' },
      ),
    ).toBe('Review commit abc123 (Fix the parser): git show abc123.');
  });

  it('names the pull request, its head, its base and the diff', () => {
    expect(
      targetSentence(
        { kind: 'pr', number: 12 },
        {
          title: 'Add retries',
          head: 'feat/retry',
          base: 'main',
          mergeBase: 'def456',
        },
      ),
    ).toBe(
      'Review pull request #12 "Add retries", checked out as feat/retry, against main from merge base def456: git diff def456.',
    );
  });
});
