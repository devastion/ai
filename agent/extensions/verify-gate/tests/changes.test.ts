import { execFile } from 'node:child_process';
import { statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { ExecResult } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspace, gitAvailable, userGit, write } from '../../checkpoint/tests/workspace.ts';
import type { Workspace } from '../../checkpoint/tests/workspace.ts';
import { fingerprint, hasChanges, parsePorcelain } from '../src/changes.ts';
import type { StatFn } from '../src/changes.ts';

// oxlint-disable-next-line typescript/strict-void-return -- `promisify` overloads of `execFile` confuse the rule
const run = promisify(execFile);

async function exec(command: string, args: string[], options?: { cwd?: string }): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await run(command, args, { cwd: options?.cwd, encoding: 'utf8' });
    return { stdout, stderr, code: 0, killed: false, truncated: false };
  } catch (error: unknown) {
    return { stdout: '', stderr: String(error), code: 1, killed: false, truncated: false };
  }
}

function stat(path: string): ReturnType<StatFn> {
  try {
    const { size, mtimeMs } = statSync(path);
    return { size, mtimeMs };
  } catch {
    return undefined;
  }
}

function truncated(): Promise<ExecResult> {
  return Promise.resolve({ stdout: '?? a\0', stderr: '', code: 0, killed: false, truncated: true });
}

function many(_command: string, args: string[]): Promise<ExecResult> {
  return Promise.resolve({
    stdout: args.includes('rev-parse')
      ? '/repo\n'
      : Array.from({ length: 10_001 }, (_, i) => `?? ${String(i)}\0`).join(''),
    stderr: '',
    code: 0,
    killed: false,
    truncated: false,
  });
}

describe('snapshot limits', () => {
  it('rejects truncated output and snapshots with too many paths', async () => {
    await expect(fingerprint(truncated, '/repo', stat)).resolves.toBeUndefined();
    await expect(fingerprint(many, '/repo', stat)).resolves.toBeUndefined();
  });
});

describe('parsePorcelain', () => {
  it('returns both paths of a rename and skips nothing else', () => {
    expect(parsePorcelain('R  new.ts\0old.ts\0 M a.ts\0?? b.ts\0')).toStrictEqual(['new.ts', 'old.ts', 'a.ts', 'b.ts']);
    expect(parsePorcelain('')).toStrictEqual([]);
  });
});

const NONE: string | undefined = undefined;

describe('hasChanges', () => {
  it('is true for an edit or for different fingerprints', () => {
    expect([
      hasChanges(true, NONE, NONE),
      hasChanges(false, 'a', 'b'),
      hasChanges(false, 'a', 'a'),
      hasChanges(false, NONE, 'b'),
      hasChanges(false, 'a', NONE),
    ]).toStrictEqual([true, true, false, false, false]);
  });
});

describe.runIf(gitAvailable())('fingerprint', () => {
  let workspace: Workspace | undefined;

  afterEach(() => {
    workspace?.cleanup();
    workspace = undefined;
  });

  function repo(): string {
    workspace = createWorkspace();
    const { project } = workspace;
    userGit(project, 'init', '-q');
    write(project, 'a.ts', 'one\n');
    userGit(project, 'add', '.');
    userGit(project, 'commit', '-q', '-m', 'init');
    return project;
  }

  it('is undefined outside a git repository', async () => {
    workspace = createWorkspace();

    await expect(fingerprint(exec, workspace.project, stat)).resolves.toBeUndefined();
  });

  it('is stable while nothing changes', async () => {
    const project = repo();
    const first = await fingerprint(exec, project, stat);

    expect(first).toBeTypeOf('string');
    await expect(fingerprint(exec, project, stat)).resolves.toBe(first);
  });

  it('changes when a file is modified, again when it is modified again, and for untracked files', async () => {
    const project = repo();
    const clean = await fingerprint(exec, project, stat);
    write(project, 'a.ts', 'two\n');
    const modified = await fingerprint(exec, project, stat);

    expect(modified).not.toBe(clean);

    write(project, 'a.ts', 'three!\n');
    const again = await fingerprint(exec, project, stat);

    expect(again).not.toBe(modified);

    write(project, 'new.ts', 'x');

    await expect(fingerprint(exec, project, stat)).resolves.not.toBe(again);
  });

  it('detects edits to a previously untracked nested file', async () => {
    const project = repo();
    write(project, 'new/nested/file.ts', 'one');
    const before = await fingerprint(exec, project, stat);

    expect(before).toBeTypeOf('string');

    write(project, 'new/nested/file.ts', 'longer content');

    await expect(fingerprint(exec, project, stat)).resolves.not.toBe(before);
  });

  it('notices a new mtime on an already modified file', async () => {
    const project = repo();
    write(project, 'a.ts', 'two\n');
    const before = await fingerprint(exec, project, stat);
    utimesSync(join(project, 'a.ts'), new Date(1), new Date(1));

    await expect(fingerprint(exec, project, stat)).resolves.not.toBe(before);
  });

  it('handles renames and works from a subdirectory', async () => {
    const project = repo();
    userGit(project, 'mv', 'a.ts', 'b.ts');
    write(project, 'sub/x.ts', 'x');
    const root = await fingerprint(exec, project, stat);

    expect(root).toBeTypeOf('string');
    await expect(fingerprint(exec, join(project, 'sub'), stat)).resolves.toBe(root);
  });
});
