/* oxlint-disable typescript/promise-function-async -- exec doubles return pre-resolved promises, as pi's exec does */
/* oxlint-disable typescript/prefer-readonly-parameter-types -- test doubles record calls into mutable arrays */
import { describe, expect, it } from 'vitest';

import { badges, branchTone, parseNumstat, parseStashCount, parseStatusV2, runGitRefresh } from '../src/git.ts';
import type { ExecFn } from '../src/git.ts';
import { GIT } from './fixtures.ts';

const STATUS = [
  '# branch.oid 1234',
  '# branch.head main',
  '# branch.upstream origin/main',
  '# branch.ab +1 -0',
  '1 M. N... 100644 100644 100644 a b src/a.ts',
  '1 A. N... 000000 100644 100644 a b src/b.ts',
  '1 .M N... 100644 100644 100644 a b src/c.ts',
  '1 .M N... 100644 100644 100644 a b src/d.ts',
  '2 .M N... 100644 100644 100644 a b R100 src/e.ts\tsrc/old.ts',
  '? new.txt',
  '! ignored.log',
].join('\n');

describe('parseStatusV2', () => {
  it('counts staged, modified and untracked files and the upstream distance', () => {
    expect(parseStatusV2(STATUS)).toMatchObject({
      branch: 'main',
      staged: 2,
      modified: 3,
      untracked: 1,
      conflicts: 0,
      ahead: 1,
      behind: 0,
    });
  });

  it('reports a detached head', () => {
    expect(parseStatusV2('# branch.oid abc\n# branch.head (detached)\n').branch).toBe('detached');
  });

  it('reads no upstream as ahead 0 and behind 0', () => {
    expect(parseStatusV2('# branch.oid abc\n# branch.head main\n')).toMatchObject({ ahead: 0, behind: 0 });
  });

  it('counts unmerged entries as conflicts and flags a repository without commits', () => {
    const parsed = parseStatusV2('# branch.oid (initial)\n# branch.head main\nu UU N... 1 2 3 4 a b c f\n');
    expect(parsed).toMatchObject({ conflicts: 1, staged: 0, initial: true });
  });
});

describe('parseNumstat and parseStashCount', () => {
  it('sums text files and counts binary files as 0', () => {
    expect(parseNumstat('10\t2\ta.ts\n-\t-\timg.png\n')).toStrictEqual({ added: 10, removed: 2 });
  });

  it('counts the lines of the stash list', () => {
    expect(parseStashCount('stash@{0}: a\nstash@{1}: b\n')).toBe(2);
    expect(parseStashCount('')).toBe(0);
  });
});

describe('badges and branch colour', () => {
  it('renders nothing when every count is zero', () => {
    expect(badges({ ...GIT, staged: 0, modified: 0, untracked: 0, ahead: 0 })).toStrictEqual([]);
  });

  it('lists the non-zero badges in the specified order', () => {
    const shown = badges({ ...GIT, conflicts: 1, stashes: 3, behind: 2 });
    expect(shown.map((badge) => badge.text)).toStrictEqual(['+2', '!3', '?1', '=1', '*3', '⇡1', '⇣2']);
    expect(shown.find((badge) => badge.text === '=1')?.tone).toBe('error');
    expect(shown.find((badge) => badge.text === '!3')?.tone).toBe('dim');
  });

  it('colours a diverged or conflicted branch error and others default', () => {
    expect(branchTone({ conflicts: 0, ahead: 2, behind: 1 })).toBe('error');
    expect(branchTone({ conflicts: 1, ahead: 0, behind: 0 })).toBe('error');
    expect(branchTone({ conflicts: 0, ahead: 2, behind: 0 })).toBeUndefined();
  });
});

type Reply = { stdout?: string; stderr?: string; code?: number };

function execWith(replies: Record<string, Reply>, calls: string[][] = []): ExecFn {
  return (_command, args) => {
    calls.push([...args]);
    const key = args.find((arg) => arg in replies) ?? '';
    const reply = replies[key] ?? {};
    return Promise.resolve({ stdout: reply.stdout ?? '', stderr: reply.stderr ?? '', code: reply.code ?? 0 });
  };
}

describe('runGitRefresh', () => {
  it('combines status, stash count and diff', async () => {
    const outcome = await runGitRefresh(
      execWith({ status: { stdout: STATUS }, stash: { stdout: 'a\n' }, HEAD: { stdout: '5\t1\tx\n' } }),
      '/repo',
    );
    expect(outcome).toMatchObject({ kind: 'ok', info: { staged: 2, stashes: 1, added: 5, removed: 1 } });
  });

  it('compares the index in a repository without commits', async () => {
    const calls: string[][] = [];
    const outcome = await runGitRefresh(
      execWith(
        {
          status: { stdout: '# branch.oid (initial)\n# branch.head main\n' },
          HEAD: { code: 128, stderr: 'bad revision' },
          '--cached': { stdout: '7\t0\tnew.ts\n' },
        },
        calls,
      ),
      '/repo',
    );
    expect(outcome).toMatchObject({ kind: 'ok', info: { added: 7, removed: 0 } });
    expect(calls.flat()).toContain('--cached');
  });

  it('reports not-repo for git exit 128 with the usual message', async () => {
    const outcome = await runGitRefresh(
      execWith({ status: { code: 128, stderr: 'fatal: not a git repository (or any parent)' } }),
      '/tmp',
    );
    expect(outcome).toStrictEqual({ kind: 'not-repo' });
  });

  it('reports failed for a timeout and for a spawn error', async () => {
    const timedOut = await runGitRefresh(execWith({ status: { code: 143 } }), '/repo');
    const broken = await runGitRefresh(() => Promise.reject(new Error('ENOENT')), '/repo');
    expect(timedOut).toStrictEqual({ kind: 'failed' });
    expect(broken).toStrictEqual({ kind: 'failed' });
  });

  it('passes the cwd and the 2 s timeout to every command', async () => {
    const seen: Array<{ cwd: string; timeout: number }> = [];
    await runGitRefresh((_command, _args, options) => {
      seen.push({ ...options });
      return Promise.resolve({ stdout: '', stderr: '', code: 0 });
    }, '/repo');
    expect(seen).toStrictEqual(Array.from({ length: 3 }, () => ({ cwd: '/repo', timeout: 2000 })));
  });
});
