import { stat } from 'node:fs/promises';

import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import {
  aheadBehind,
  branchExists,
  currentBranch,
  git,
  gitOrThrow,
  isDirty,
  recordBase,
} from './git.ts';
import { branchName, resumeCommand, validateName, worktreeDir } from './names.ts';
import { baseOf, CREATED_ENTRY, findEntry, loadRepo, refuse } from './repo.ts';
import type { Entry, Env, Repo } from './repo.ts';
import { copyFiles, copyRefusal, runSetup } from './setup.ts';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;

/**
 * Worktree spec §4.1 step 5. VERIFY (checked against pi 1.7.0 types): `ctx.newSession` and
 * `switchSession` take no working directory, so a session cannot start in a worktree. The command
 * goes to the clipboard; when copying fails, the notification shows it without "(copied)".
 */
async function openWorktree(env: Env, ctx: ExtensionCommandContext, dir: string): Promise<void> {
  const command = resumeCommand(dir);
  try {
    await env.deps.copyToClipboard(command);
  } catch {
    ctx.ui.notify(`Worktree ready. Run: ${command}`, 'info');
    return;
  }
  ctx.ui.notify(`Worktree ready. Run (copied): ${command}`, 'info');
}

async function checkCreatable(env: Env, repo: Repo, branch: string): Promise<void> {
  if (await branchExists(env.exec, repo.main, branch)) {
    return refuse(`Branch ${branch} already exists.`);
  }
  for (const file of repo.config.copy) {
    const refusal = copyRefusal(file);
    if (refusal !== undefined) {
      return refuse(`Config "copy": ${refusal}.`);
    }
  }
  return undefined;
}

export async function createWorktree(
  env: Env,
  ctx: ExtensionCommandContext,
  args: readonly string[],
): Promise<void> {
  const [name, baseArg] = args;
  if (name === undefined) {
    return refuse('Usage: /worktree new <name> [base]');
  }
  const repo = await loadRepo(env, ctx);
  const invalid = validateName(
    name,
    repo.entries.map((entry) => entry.name),
  );
  if (invalid !== undefined) {
    return refuse(invalid);
  }
  const branch = branchName(repo.config.branchPrefix, name);
  await checkCreatable(env, repo, branch);
  const base = baseArg ?? (await currentBranch(env.exec, ctx.cwd));
  if (base === '') {
    return refuse('HEAD is detached; pass a base: /worktree new <name> <base>');
  }
  const dir = worktreeDir(repo.root, name);
  await gitOrThrow(env.exec, repo.main, ['worktree', 'add', '-b', branch, dir, base]);
  await recordBase(env.exec, repo.main, branch, base);
  const report = await copyFiles(repo.main, dir, repo.config.copy);
  if (report.skipped.length > 0) {
    ctx.ui.notify(`Not copied (missing or not a file): ${report.skipped.join(', ')}`, 'warning');
  }
  await runSetup({ exec: env.exec, ctx, name, dir, commands: repo.config.setup });
  env.pi.appendEntry(CREATED_ENTRY, { name, dir, branch, base });
  await openWorktree(env, ctx, dir);
}

function formatAge(ms: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / MS_PER_MINUTE));
  if (minutes < MINUTES_PER_HOUR) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  return hours < HOURS_PER_DAY ? `${hours}h` : `${Math.floor(hours / HOURS_PER_DAY)}d`;
}

async function ageOf(dir: string): Promise<string> {
  try {
    const info = await stat(dir);
    return `, ${formatAge(info.birthtimeMs)} old`;
  } catch {
    return '';
  }
}

async function describeEntry(
  env: Env,
  ctx: ExtensionCommandContext,
  repo: Repo,
  entry: Entry,
): Promise<string> {
  const base = await baseOf(env, ctx, repo, entry);
  const dirty = (await isDirty(env.exec, entry.dir)) ? 'dirty' : 'clean';
  const counts =
    base === undefined ? undefined : await aheadBehind(env.exec, repo.main, base, entry.branch);
  const track = counts === undefined ? '' : `, ${counts.ahead} ahead, ${counts.behind} behind`;
  const age = await ageOf(entry.dir);
  const marker = repo.current?.name === entry.name ? '* ' : '  ';
  return `${marker}${entry.name}  ${entry.branch}  base ${base ?? 'unknown'}  ${dirty}${track}${age}`;
}

export async function listAll(env: Env, ctx: ExtensionCommandContext): Promise<void> {
  const repo = await loadRepo(env, ctx);
  if (repo.entries.length === 0) {
    ctx.ui.notify(`No worktrees under ${repo.root}.`, 'info');
    return;
  }
  const lines: string[] = [];
  for (const entry of repo.entries) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- keeps the listing in git's order
    lines.push(await describeEntry(env, ctx, repo, entry));
  }
  ctx.ui.notify(lines.join('\n'), 'info');
}

export async function switchTo(
  env: Env,
  ctx: ExtensionCommandContext,
  args: readonly string[],
): Promise<void> {
  const [name] = args;
  if (name === undefined) {
    return refuse('Usage: /worktree switch <name>');
  }
  const entry = findEntry(await loadRepo(env, ctx), name);
  await openWorktree(env, ctx, entry.dir);
}

async function showChanges(
  env: Env,
  ctx: ExtensionCommandContext,
  entry: Entry,
  base: string,
): Promise<void> {
  const diff = await gitOrThrow(env.exec, entry.dir, ['diff', '--stat', `${base}...HEAD`]);
  const log = await gitOrThrow(env.exec, entry.dir, ['log', '--oneline', `${base}..HEAD`]);
  const text = `${entry.branch} vs ${base}\n${diff || '(no changes)'}\n\n${log || '(no commits)'}`;
  ctx.ui.notify(text, 'info');
}

async function mergeLocally(env: Env, repo: Repo, entry: Entry, base: string): Promise<void> {
  if (await isDirty(env.exec, repo.main)) {
    return refuse(`The main checkout (${repo.main}) has uncommitted changes; clean it first.`);
  }
  const onBranch = await currentBranch(env.exec, repo.main);
  if (onBranch !== base) {
    const where = onBranch === '' ? 'a detached HEAD' : `"${onBranch}"`;
    return refuse(`The main checkout is on ${where}, not on ${base}; check out ${base} there.`);
  }
  // `--no-edit` because pi.exec has no terminal for an editor.
  const merge = await git(env.exec, repo.main, ['merge', '--no-ff', '--no-edit', entry.branch]);
  if (merge.code !== 0) {
    await git(env.exec, repo.main, ['merge', '--abort']);
    return refuse('Merge conflicts; resolve in the worktree (/resolve-conflicts) and retry.');
  }
}

export async function finish(env: Env, ctx: ExtensionCommandContext): Promise<void> {
  const repo = await loadRepo(env, ctx);
  const { current } = repo;
  if (current === undefined) {
    return refuse('Run /worktree done inside a worktree session.');
  }
  const base = await baseOf(env, ctx, repo, current);
  if (base === undefined) {
    return refuse(`The base of ${current.branch} is unknown.`);
  }
  await showChanges(env, ctx, current, base);
  if (await isDirty(env.exec, current.dir)) {
    return refuse('Commit or discard changes first (/commit).');
  }
  const merge = `Merge into ${base} locally`;
  const keep = 'Keep branch, remove worktree';
  const choice = ctx.hasUI
    ? await ctx.ui.select(`Finish worktree ${current.name}`, [merge, keep, 'Cancel'])
    : undefined;
  if (choice !== merge && choice !== keep) {
    ctx.ui.notify('Cancelled.', 'info');
    return;
  }
  if (choice === merge) {
    await mergeLocally(env, repo, current, base);
  }
  await gitOrThrow(env.exec, repo.main, ['worktree', 'remove', current.dir]);
  if (choice === merge) {
    // Safe delete only: refuses when the branch is not merged.
    await gitOrThrow(env.exec, repo.main, ['branch', '-d', current.branch]);
  }
  ctx.ui.notify(`Worktree ${current.name} removed. Continue in the main checkout.`, 'info');
  await openWorktree(env, ctx, repo.main);
}

export async function removeWorktree(
  env: Env,
  ctx: ExtensionCommandContext,
  args: readonly string[],
): Promise<void> {
  const [name] = args;
  if (name === undefined) {
    return refuse('Usage: /worktree remove <name>');
  }
  const repo = await loadRepo(env, ctx);
  const entry = findEntry(repo, name);
  if (repo.current?.name === name) {
    return refuse('Cannot remove the worktree this session runs in; use /worktree done.');
  }
  if (!ctx.hasUI) {
    return refuse('Removing a worktree needs a UI to confirm.');
  }
  if (await isDirty(env.exec, entry.dir)) {
    const phrase = `discard ${name}`;
    const typed = await ctx.ui.input(`Worktree ${name} has uncommitted changes`, phrase);
    if (typed !== phrase) {
      return refuse(`Not removed: type "${phrase}" to remove a dirty worktree.`);
    }
    await gitOrThrow(env.exec, repo.main, ['worktree', 'remove', '--force', entry.dir]);
  } else {
    const approved = await ctx.ui.confirm(
      `Remove worktree ${name}?`,
      `The branch ${entry.branch} is kept.`,
    );
    if (!approved) {
      return;
    }
    await gitOrThrow(env.exec, repo.main, ['worktree', 'remove', entry.dir]);
  }
  ctx.ui.notify(`Worktree ${name} removed; branch ${entry.branch} kept.`, 'info');
}
