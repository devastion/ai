import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createSandbox, startMockModel } from '../src/index.ts';
import type { MockModel, Sandbox } from '../src/index.ts';

let model: MockModel | undefined;
let sandbox: Sandbox | undefined;

afterEach(async () => {
  await sandbox?.cleanup();
  await model?.close();
  sandbox = undefined;
  model = undefined;
});

const IDENTITY = [
  '-c',
  'user.name=test',
  '-c',
  'user.email=test@example.com',
  '-c',
  'commit.gpgsign=false',
];

function git(cwd: string, ...args: Array<string>): string {
  return execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8' });
}

function toolText(index: number): string {
  return model?.requests[index]?.messages.at(-1)?.text ?? '';
}

describe('git tools (binary, print mode)', () => {
  it('runs a Task worktree from creation to a refused landing, through a conflicting rebase', async () => {
    model = await startMockModel([
      {
        toolCalls: [
          {
            name: 'git_worktree',
            arguments: { action: 'create', slug: 'feat', base: 'main' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'write',
            arguments: {
              path: '.worktrees/feat/a.txt',
              content: 'one\nfeat\nthree\n',
            },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_stage',
            arguments: { worktree: 'feat', action: 'stage', paths: ['a.txt'] },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_commit',
            arguments: { worktree: 'feat', message: 'Change line two' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'write',
            arguments: { path: 'a.txt', content: 'one\nmain\nthree\n' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'bash',
            arguments: {
              command:
                'git add a.txt && git -c user.name=test -c user.email=test@example.com commit -qm "Change line two on main"',
            },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_rebase',
            arguments: { worktree: 'feat', action: 'onto_base' },
          },
        ],
      },
      { toolCalls: [{ name: 'git_status', arguments: { worktree: 'feat' } }] },
      {
        toolCalls: [
          {
            name: 'write',
            arguments: {
              path: '.worktrees/feat/a.txt',
              content: 'one\nresolved\nthree\n',
            },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_stage',
            arguments: { worktree: 'feat', action: 'stage', paths: ['a.txt'] },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_rebase',
            arguments: { worktree: 'feat', action: 'continue' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_worktree',
            arguments: { action: 'status', slug: 'feat' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_merge',
            arguments: { worktree: 'feat', action: 'land' },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_worktree',
            arguments: { action: 'finish', slug: 'feat', checked: true },
          },
        ],
      },
      {
        toolCalls: [
          {
            name: 'git_worktree',
            arguments: { action: 'remove', slug: 'feat' },
          },
        ],
      },
      { text: 'Done.' },
    ]);
    sandbox = await createSandbox({ model });
    const project = sandbox.project;
    await sandbox.write('a.txt', 'one\ntwo\nthree\n');
    await sandbox.write('.gitignore', '/.worktrees/\n');
    await sandbox.extensionsJson({
      tools: { git: { commit: { confirm: 'never' } } },
    });
    git(project, 'init', '-q', '-b', 'main');
    git(project, 'add', '.');
    git(project, 'commit', '-qm', 'initial');

    const result = await sandbox.print(
      'Change line two on a Task worktree, then land it.',
    );
    expect(result.code, result.stderr).toBe(0);
    expect(model.requests).toHaveLength(16);

    expect(toolText(1)).toContain('worktree: created');
    expect(toolText(1)).toContain('branch feat');
    expect(toolText(4)).toContain('committed 1 file(s): Change line two');
    expect(toolText(7)).toContain('rebase onto main stopped');
    expect(toolText(7)).toContain('a.txt: both-modified');
    expect(toolText(8)).toContain('rebase in progress');
    expect(toolText(11)).toContain('rebase completed');
    expect(toolText(12)).toContain('ahead 1, behind 0 of main');
    expect(toolText(13)).toContain('needs the user to confirm');
    expect(toolText(14)).toContain('finish stopped at land');
    expect(toolText(14)).toContain('there is no user');
    expect(toolText(15)).toContain('not removed');

    expect(git(project, 'show', 'main:a.txt')).toBe('one\nmain\nthree\n');
    expect(git(project, 'show', 'feat:a.txt')).toBe('one\nresolved\nthree\n');
    expect(git(project, 'log', '-1', '--format=%s', 'feat')).toBe(
      'Change line two\n',
    );
    expect(git(project, 'merge-base', '--is-ancestor', 'main', 'feat')).toBe(
      '',
    );
    expect(git(project, 'rev-parse', '--verify', 'main')).not.toBe(
      git(project, 'rev-parse', 'feat'),
    );
    expect(git(project, 'worktree', 'list', '--porcelain')).toContain(
      '.worktrees/feat',
    );
    expect(git(project, 'status', '--porcelain')).toBe('');
  });
});
