import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';
import { operation } from './state.ts';
import type { OperationName } from './state.ts';
import { isClean } from './write.ts';
import { rebasePlan } from './rebase.ts';

export interface TaskState {
  branch: string;
  base: string | undefined;
  behind: number;
  ahead: number;
  clean: boolean;
  operation: OperationName | undefined;
  landed: boolean;
  published: number;
}

export async function taskState(
  root: string,
  path: string,
  branch: string,
  base: string | undefined,
  options: RunOptions = {},
): Promise<TaskState> {
  const clean = await isClean(path, options);
  const op = await operation(path, options);
  if (base === undefined) {
    return {
      branch,
      base,
      behind: 0,
      ahead: 0,
      clean,
      operation: op,
      landed: false,
      published: 0,
    };
  }
  const counts = await runGit(
    root,
    ['rev-list', '--left-right', '--count', `${base}...${branch}`],
    options,
  );
  const [behind = 0, ahead = 0] = counts.ok
    ? counts.stdout.trim().split(/\s+/).map(Number)
    : [];
  const ancestor = await runGit(
    root,
    ['merge-base', '--is-ancestor', branch, base],
    options,
  );
  const plan = await rebasePlan(path, base, options);
  return {
    branch,
    base,
    behind,
    ahead,
    clean,
    operation: op,
    landed: ancestor.ok,
    published: plan.published,
  };
}

export function nextStep(state: TaskState, slug: string): string {
  if (state.operation !== undefined) {
    return `resolve the ${state.operation} in progress, git_stage the files, then git_${state.operation === 'rebase' ? 'rebase' : 'merge'} continue`;
  }
  if (state.landed) {
    return `already landed on ${state.base}: git_worktree remove ${slug}`;
  }
  if (!state.clean) {
    return 'commit the changes: git_stage, then git_commit';
  }
  if (state.base !== undefined && state.behind > 0) {
    return state.published > 0
      ? `git_merge from_base to bring ${state.base} in (commits are published)`
      : `git_rebase onto_base to replay onto ${state.base}`;
  }
  if (state.ahead > 0) {
    return `git_merge land to fast-forward ${state.base ?? 'the base'}`;
  }
  return 'nothing to land: the branch has no commits beyond its base';
}
