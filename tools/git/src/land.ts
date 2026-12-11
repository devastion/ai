import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';
import { linkedWorktrees } from './query.ts';
import { isClean } from './write.ts';
import type { Outcome } from './write.ts';

export interface LandPlan {
  ok: true;
  branch: string;
  base: string;
  commits: number;
  baseCheckout: string | undefined;
  baseOid: string;
  branchOid: string;
}

export interface LandRefusal {
  ok: false;
  reason: string;
}

async function revision(
  cwd: string,
  name: string,
  options?: RunOptions,
): Promise<string | undefined> {
  const run = await runGit(
    cwd,
    ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`],
    options,
  );
  return run.ok ? run.stdout.trim() : undefined;
}

export async function landPlan(
  cwd: string,
  branch: string,
  base: string,
  options: RunOptions = {},
): Promise<LandPlan | LandRefusal> {
  const baseOid = await revision(cwd, base, options);
  const branchOid = await revision(cwd, branch, options);
  if (baseOid === undefined || branchOid === undefined) {
    return {
      ok: false,
      reason: `branch ${baseOid === undefined ? base : branch} does not exist`,
    };
  }
  const ancestor = await runGit(
    cwd,
    ['merge-base', '--is-ancestor', baseOid, branchOid],
    options,
  );
  if (!ancestor.ok) {
    return {
      ok: false,
      reason: `${base} has commits that ${branch} does not contain; rebase ${branch} onto ${base} first`,
    };
  }
  const count = await runGit(
    cwd,
    ['rev-list', '--count', `${baseOid}..${branchOid}`],
    options,
  );
  const worktrees = await linkedWorktrees(cwd, options);
  const checkout = worktrees.ok
    ? worktrees.value.find((w) => w.branch === base && !w.prunable)
    : undefined;
  return {
    ok: true,
    branch,
    base,
    commits: count.ok ? Number(count.stdout.trim()) : 0,
    baseCheckout: checkout?.path,
    baseOid,
    branchOid,
  };
}

export async function land(
  cwd: string,
  plan: LandPlan,
  options: RunOptions = {},
): Promise<Outcome> {
  if (plan.baseCheckout !== undefined) {
    if (!(await isClean(plan.baseCheckout, options))) {
      return {
        ok: false,
        error: `${plan.base} is checked out in ${plan.baseCheckout} with uncommitted changes; commit or stash them first`,
      };
    }
    const merged = await runGit(
      plan.baseCheckout,
      ['merge', '--ff-only', plan.branch],
      options,
    );
    return merged.ok ? { ok: true } : { ok: false, error: merged.stderr };
  }
  const moved = await runGit(
    cwd,
    [
      'update-ref',
      '-m',
      `land ${plan.branch}`,
      `refs/heads/${plan.base}`,
      plan.branchOid,
      plan.baseOid,
    ],
    options,
  );
  return moved.ok ? { ok: true } : { ok: false, error: moved.stderr };
}
