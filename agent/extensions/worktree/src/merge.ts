import { currentBranch, git, isDirty } from './git.ts';
import { refuse } from './repo.ts';
import type { Entry, Env, Repo } from './repo.ts';

function detailOf(result: { stdout: string; stderr: string; code: number }): string {
  return result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
}

async function checkMainReady(env: Env, repo: Repo, base: string): Promise<void> {
  if (await isDirty(env.exec, repo.main)) {
    return refuse(`The main checkout (${repo.main}) has uncommitted changes; clean it first.`);
  }
  const onBranch = await currentBranch(env.exec, repo.main);
  if (onBranch !== base) {
    const where = onBranch === '' ? 'a detached HEAD' : `"${onBranch}"`;
    return refuse(`The main checkout is on ${where}, not on ${base}; check out ${base} there.`);
  }
  return undefined;
}

/** Merges the worktree branch into `base` in the main checkout (worktree spec §4.4 step 4). */
export async function mergeLocally(
  env: Env,
  repo: Repo,
  entry: Entry,
  base: string,
): Promise<void> {
  await checkMainReady(env, repo, base);
  // `--no-edit` because pi.exec has no terminal for an editor.
  const merge = await git(env.exec, repo.main, ['merge', '--no-ff', '--no-edit', entry.branch]);
  if (merge.code === 0) {
    return undefined;
  }
  // A real conflict leaves MERGE_HEAD behind; any other failure does not start a merge.
  const midMerge = await git(env.exec, repo.main, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
  if (midMerge.code !== 0) {
    return refuse(`git merge ${entry.branch} failed: ${detailOf(merge)}`);
  }
  const abort = await git(env.exec, repo.main, ['merge', '--abort']);
  if (abort.code !== 0) {
    return refuse(
      `Merge conflicts, and git merge --abort failed: ${detailOf(abort)}. The main checkout (${repo.main}) may be mid-merge; run git merge --abort there.`,
    );
  }
  return refuse('Merge conflicts; resolve in the worktree (/resolve-conflicts) and retry.');
}
