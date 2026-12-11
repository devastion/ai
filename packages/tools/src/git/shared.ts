import { listTasks, repoInfo, runGit, taskBase } from '@devastion/git';
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent';
export interface TextResult {
  content: Array<{ type: 'text'; text: string }>;
  details: undefined;
}

export function text(value: string): TextResult {
  return { content: [{ type: 'text', text: value }], details: undefined };
}

export interface Target {
  root: string;
  cwd: string;
  branch: string | undefined;
  base: string | undefined;
  slug: string | undefined;
}

export type Resolved =
  | { ok: true; target: Target }
  | { ok: false; reason: string };

export function mainRootOf(commonDir: string): string {
  return commonDir.replace(/\/\.git$/, '');
}

export async function resolveTarget(
  ctx: ExtensionToolContext,
  worktree: string | undefined,
  dir: string,
): Promise<Resolved> {
  const info = await repoInfo(ctx.cwd, ctx.signal);
  if (!info.ok) {
    return { ok: false, reason: info.reason };
  }
  const root = mainRootOf(info.commonDir);
  if (worktree === undefined || worktree.trim() === '') {
    const branch = await currentBranch(ctx.cwd, ctx.signal);
    const base =
      branch === undefined ? undefined : await taskBase(root, branch);
    return {
      ok: true,
      target: { root, cwd: ctx.cwd, branch, base, slug: undefined },
    };
  }
  const slug = worktree.trim();
  const tasks = await listTasks(ctx.cwd, dir, { signal: ctx.signal });
  if (!Array.isArray(tasks)) {
    return { ok: false, reason: tasks.reason };
  }
  const task = tasks.find((t) => t.slug === slug);
  if (task === undefined) {
    return {
      ok: false,
      reason: `no Task worktree "${slug}"; the git_worktree tool lists them`,
    };
  }
  if (task.missing) {
    return {
      ok: false,
      reason: `the Task worktree "${slug}" is missing on disk`,
    };
  }
  const base =
    task.branch === undefined ? undefined : await taskBase(root, task.branch);
  return {
    ok: true,
    target: { root, cwd: task.path, branch: task.branch, base, slug },
  };
}

async function currentBranch(
  cwd: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const run = await runGit(
    cwd,
    ['symbolic-ref', '--quiet', '--short', 'HEAD'],
    { signal },
  );
  return run.ok ? run.stdout.trim() : undefined;
}

export function refusal(reason: string): TextResult {
  return text(`git: refused: ${reason}`);
}
