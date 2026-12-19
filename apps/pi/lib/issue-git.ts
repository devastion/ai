import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export type GitRun = (
  args: ReadonlyArray<string>,
  cwd: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

export function worktreeRoot(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
  return join(base, 'agent', 'worktrees');
}

// Synchronous so agent_end stamps AC results before agent_settled reads them.
export function headSync(cwd: string): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

async function output(run: GitRun, cwd: string, args: ReadonlyArray<string>) {
  try {
    const result = await run(args, cwd);
    return result.code === 0 ? result.stdout.trim() : undefined;
  } catch {
    return undefined;
  }
}

async function succeeds(run: GitRun, cwd: string, args: ReadonlyArray<string>) {
  try {
    return (await run(args, cwd)).code === 0;
  } catch {
    return false;
  }
}

export async function isolatePreflight(
  run: GitRun,
  cwd: string,
): Promise<
  | { ok: false; reason: string }
  | { ok: true; repo: string; head: string; branch: string; dirty: boolean }
> {
  if (
    (await output(run, cwd, ['rev-parse', '--is-inside-work-tree'])) !== 'true'
  ) {
    return {
      ok: false,
      reason: 'This directory is not inside a git work tree.',
    };
  }
  const dirs = (
    await output(run, cwd, [
      'rev-parse',
      '--path-format=absolute',
      '--git-dir',
      '--git-common-dir',
    ])
  )?.split('\n');
  if (!dirs || dirs.length !== 2 || dirs[0] !== dirs[1]) {
    return {
      ok: false,
      reason: 'Run /issue from the main checkout, not a linked worktree.',
    };
  }
  const branch = await output(run, cwd, [
    'symbolic-ref',
    '--quiet',
    '--short',
    'HEAD',
  ]);
  if (!branch) {
    return {
      ok: false,
      reason: 'HEAD is not on a branch. Check out a branch first.',
    };
  }
  const head = await output(run, cwd, ['rev-parse', 'HEAD']);
  const top = await output(run, cwd, ['rev-parse', '--show-toplevel']);
  if (!head || !top) {
    return { ok: false, reason: 'The repository has no commits yet.' };
  }
  const status = await output(run, cwd, ['status', '--porcelain']);
  return { ok: true, repo: basename(top), head, branch, dirty: status !== '' };
}

export async function addWorktree(
  run: GitRun,
  cwd: string,
  path: string,
  branch: string,
  head: string,
): Promise<{ ok: false; reason: string } | { ok: true; workspace: string }> {
  if (existsSync(path)) {
    return {
      ok: false,
      reason: `${path} already exists. Remove it or cancel the issue.`,
    };
  }
  if (
    await succeeds(run, cwd, [
      'show-ref',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`,
    ])
  ) {
    return { ok: false, reason: `Branch ${branch} already exists.` };
  }
  mkdirSync(dirname(path), { recursive: true });
  try {
    const result = await run(
      ['worktree', 'add', '-b', branch, path, head],
      cwd,
    );
    if (result.code !== 0) {
      return {
        ok: false,
        reason: result.stderr.trim() || 'git worktree add failed.',
      };
    }
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error ? error.message : 'git worktree add failed.',
    };
  }
  return { ok: true, workspace: realpathSync(path) };
}

export async function isClean(run: GitRun, dir: string): Promise<boolean> {
  return (await output(run, dir, ['status', '--porcelain'])) === '';
}

export function isAncestor(
  run: GitRun,
  dir: string,
  ancestor: string,
  descendant: string,
) {
  return succeeds(run, dir, [
    'merge-base',
    '--is-ancestor',
    ancestor,
    descendant,
  ]);
}

export async function hasCommitsAfter(
  run: GitRun,
  dir: string,
  base: string,
  branch: string,
) {
  return (
    Number(
      (await output(run, dir, ['rev-list', '--count', `${base}..${branch}`])) ??
        '0',
    ) > 0
  );
}

export function currentBranch(run: GitRun, dir: string) {
  return output(run, dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
}

export function headOf(run: GitRun, dir: string, ref = 'HEAD') {
  return output(run, dir, ['rev-parse', ref]);
}

// A conflicted merge is always aborted so the worktree is left clean.
export async function mergeInto(run: GitRun, dir: string, target: string) {
  if (await succeeds(run, dir, ['merge', '--no-edit', target])) {
    return true;
  }
  await succeeds(run, dir, ['merge', '--abort']);
  return false;
}

export function ffOnly(run: GitRun, main: string, branch: string) {
  return succeeds(run, main, ['merge', '--ff-only', branch]);
}

const allowedPath = /^(?:AGENTS\.md|docs\/decisions\/[^/]+\.md)$/u;
// Extended git headers can rename, copy, chmod or write binary content
// without ---/+++ lines naming the path, so any of them disqualifies a diff.
const extendedHeader =
  /^(?:(?:rename|copy) (?:from|to) |(?:old|new) mode |(?:new|deleted) file mode (?!100644$)|(?:dis)?similarity index |GIT binary patch|Binary files )/mu;

export function knowledgeDiffs(outcome: string) {
  const lines = outcome.split(/\r?\n/u);
  const start = lines.findIndex((line) =>
    /^##\s+Knowledge updates\s*$/iu.test(line),
  );
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##\s/u.test(line));
  const body = (end === -1 ? rest : rest.slice(0, end)).join('\n');
  return [...body.matchAll(/^```diff[^\n]*\n([\s\S]*?)^```\s*$/gmu)].map(
    ([, diff = '']) => {
      // git apply strips one leading component, so every header path must
      // carry the a/ or b/ prefix for the checked name to be the applied one.
      const headers = [
        ...[...diff.matchAll(/^(?:---|\+\+\+) (\S+)/gmu)].map(
          ([, path = '']) => path,
        ),
        ...[...diff.matchAll(/^diff --git (\S+) (\S+)/gmu)].flatMap(
          ([, from = '', to = '']) => [from, to],
        ),
      ].filter((path) => path !== '/dev/null');
      const paths = [
        ...new Set(headers.map((path) => path.replace(/^[ab]\//u, ''))),
      ];
      return {
        diff: diff.endsWith('\n') ? diff : `${diff}\n`,
        paths,
        allowed:
          paths.length > 0 &&
          !extendedHeader.test(diff) &&
          headers.every((path) => /^[ab]\//u.test(path)) &&
          paths.every(
            (path) => allowedPath.test(path) && !path.split('/').includes('..'),
          ),
      };
    },
  );
}

// Returns undefined on success, or the reason the diff was not applied.
export async function applyDiff(
  run: GitRun,
  dir: string,
  diff: string,
): Promise<string | undefined> {
  const folder = mkdtempSync(join(tmpdir(), 'pi-issue-'));
  const file = join(folder, 'update.diff');
  try {
    writeFileSync(file, diff);
    const check = await run(['apply', '--check', file], dir);
    if (check.code !== 0) {
      return check.stderr.trim() || 'git apply --check failed.';
    }
    const applied = await run(['apply', file], dir);
    return applied.code === 0
      ? undefined
      : applied.stderr.trim() || 'git apply failed.';
  } catch (error) {
    return error instanceof Error ? error.message : 'git apply failed.';
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
