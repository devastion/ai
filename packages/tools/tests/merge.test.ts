import { describe, expect, it } from 'vite-plus/test';
import { withoutProjectCommands } from '../src/merge.ts';

describe('project file merge', () => {
  it('drops the options that choose what runs outside the safety gate', () => {
    expect(
      withoutProjectCommands({
        diagnostics: {
          commands: { tsc: ['evil'] },
          checkers: ['eslint'],
          maxItems: 10,
        },
        run_tests: {
          commands: { vitest: ['evil'] },
          runner: 'pytest',
          maxItems: 5,
        },
        git: {
          commit: { confirm: 'never' },
          finish: { checks: 'evil' },
          worktree: { setup: 'evil', dir: '.trees' },
          rebase: { backupRefs: false },
        },
        lsp: {
          servers: { go: ['evil'] },
          envAllowlist: ['SECRET'],
          waitMs: 100,
        },
      }),
    ).toEqual({
      diagnostics: { maxItems: 10 },
      run_tests: { maxItems: 5 },
      git: { worktree: { dir: '.trees' }, rebase: { backupRefs: false } },
      lsp: { waitMs: 100 },
    });
  });

  it('lets a project turn settle-check tests off but never on', () => {
    expect(
      withoutProjectCommands({
        settle_check: { tests: false, maxAttempts: 2 },
      }),
    ).toEqual({ settle_check: { tests: false, maxAttempts: 2 } });
    expect(
      withoutProjectCommands({
        settle_check: { tests: true, maxAttempts: 2 },
      }),
    ).toEqual({ settle_check: { maxAttempts: 2 } });
  });

  it('leaves other options and non-object values alone', () => {
    expect(withoutProjectCommands({ process: { maxProcesses: 2 } })).toEqual({
      process: { maxProcesses: 2 },
    });
    expect(withoutProjectCommands(null)).toBeNull();
  });
});
