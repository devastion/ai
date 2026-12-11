import type {
  ExtensionAPI,
  ExtensionToolContext,
} from '@earendil-works/pi-coding-agent';
import {
  abortOperation,
  abortRebase,
  applyPatchToIndex,
  backupRef,
  commitStaged,
  continueOperation,
  continueRebase,
  conflictReport,
  land,
  landPlan,
  latestBackup,
  makeBackup,
  mergeFrom,
  nextStep,
  operation,
  rebaseOnto,
  rebasePlan,
  skipCurrent,
  stagePaths,
  stagedStat,
  taskState,
  undoRebase,
  unstagePaths,
} from '@devastion/git';
import type { OperationName } from '@devastion/git';
import { createDialogs } from '@devastion/ui/dialogs';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { GitOptions } from '../config.ts';
import { conflictText, statsText } from './format.ts';
import { refusal, resolveTarget, text } from './shared.ts';
import type { Target, TextResult } from './shared.ts';

async function hint(
  target: Target,
  signal: AbortSignal | undefined,
): Promise<string> {
  if (target.branch === undefined || target.base === undefined) {
    const staged = await stagedStat(target.cwd, { signal });
    return staged.ok && staged.value.length > 0 ? '\nnext: git_commit' : '';
  }
  const state = await taskState(
    target.root,
    target.cwd,
    target.branch,
    target.base,
    { signal },
  );
  return `\nnext: ${nextStep(state, target.slug ?? target.branch)}`;
}

export function registerWriteTools(
  pi: ExtensionAPI,
  options: () => GitOptions,
  changed: (root: string) => Promise<void>,
): void {
  const dialogs = createDialogs(pi, 'tools');
  const worktreeParameter = Type.Optional(
    Type.String({
      description:
        'A Task worktree slug (see git_worktree). Empty: the checkout the session runs in.',
    }),
  );

  async function confirmed(
    ctx: ExtensionToolContext,
    title: string,
    body: string,
    summary: string,
  ): Promise<boolean> {
    if (!ctx.hasUI) {
      return false;
    }
    return dialogs.confirm(ctx, { title, body, summary, signal: ctx.signal });
  }

  pi.registerTool({
    name: 'git_stage',
    label: 'Git stage',
    description:
      'Stage or unstage files, or apply a hunk patch to the index. Never changes the working tree.',
    promptSnippet: 'Stage files or hunks, or unstage them',
    parameters: Type.Object({
      worktree: worktreeParameter,
      action: Type.Union(
        [Type.Literal('stage'), Type.Literal('unstage'), Type.Literal('patch')],
        {
          description:
            'stage: add paths. unstage: remove paths from the index. patch: apply a diff to the index.',
        },
      ),
      paths: Type.Optional(
        Type.Array(Type.String(), {
          description:
            'Paths for stage or unstage, relative to the repository root.',
        }),
      ),
      patch: Type.Optional(
        Type.String({
          description:
            'For patch: a unified diff to stage, e.g. from git_diff.',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const resolved = await resolveTarget(
        ctx,
        params.worktree,
        options().worktree.dir,
      );
      if (!resolved.ok) {
        return refusal(resolved.reason);
      }
      const { target } = resolved;
      const scope = { signal: ctx.signal };
      let outcome;
      if (params.action === 'patch') {
        if (params.patch === undefined || params.patch.trim() === '') {
          return refusal('patch needs a diff');
        }
        outcome = await applyPatchToIndex(target.cwd, params.patch, scope);
      } else {
        const paths = params.paths ?? [];
        if (paths.length === 0) {
          return refusal(`${params.action} needs paths`);
        }
        outcome =
          params.action === 'stage'
            ? await stagePaths(target.cwd, paths, scope)
            : await unstagePaths(target.cwd, paths, scope);
      }
      if (!outcome.ok) {
        return refusal(outcome.error);
      }
      await changed(target.root);
      const staged = await stagedStat(target.cwd, scope);
      const summary = staged.ok ? `staged: ${staged.value.length} file(s)` : '';
      return text(
        `git: ${params.action} done; ${summary}${await hint(target, ctx.signal)}`,
      );
    },
  });

  pi.registerTool({
    name: 'git_commit',
    label: 'Git commit',
    description:
      'Commit what is staged with a message. Refuses with nothing staged or while a merge or rebase is in progress. Pre-commit hooks run; a failing hook stops the commit and its output is returned. Asks the user first unless git.commit.confirm is never.',
    promptSnippet: 'Commit the staged changes',
    parameters: Type.Object({
      worktree: worktreeParameter,
      message: Type.String({
        description:
          'The commit message: a subject line, a blank line, then the body.',
      }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const resolved = await resolveTarget(
        ctx,
        params.worktree,
        options().worktree.dir,
      );
      if (!resolved.ok) {
        return refusal(resolved.reason);
      }
      const { target } = resolved;
      const scope = { signal: ctx.signal };
      const message = params.message.trim();
      if (message === '') {
        return refusal('the commit message is empty');
      }
      const busy = await operation(target.cwd, scope);
      if (busy !== undefined) {
        return refusal(
          `a ${busy} is in progress; finish it with git_${busy === 'rebase' ? 'rebase' : 'merge'} continue or abort`,
        );
      }
      const staged = await stagedStat(target.cwd, scope);
      if (!staged.ok) {
        return refusal(staged.error);
      }
      if (staged.value.length === 0) {
        return refusal('nothing is staged; git_stage the files first');
      }
      if (options().commit.confirm === 'always') {
        const approved = await confirmed(
          ctx,
          `Commit ${staged.value.length} file(s)?`,
          `${statsText(staged.value)}\n\n${message.split('\n')[0]}`,
          `commit: ${message.split('\n')[0]}`,
        );
        if (!approved) {
          return refusal(
            ctx.hasUI
              ? 'the user declined the commit'
              : 'the commit needs the user to confirm, and there is no user',
          );
        }
      }
      const outcome = await commitStaged(target.cwd, `${message}\n`, scope);
      if (!outcome.ok) {
        return refusal(`the commit did not happen: ${outcome.error}`);
      }
      await changed(target.root);
      return text(
        `git: committed ${staged.value.length} file(s): ${message.split('\n')[0]}${await hint(target, ctx.signal)}`,
      );
    },
  });

  pi.registerTool({
    name: 'git_merge',
    label: 'Git merge',
    description:
      'Integrate a Task branch with its base. from_base merges the base into the worktree (for published commits). land fast-forwards the base to the worktree branch, after the user confirms. continue and abort finish or cancel a merge that stopped on conflicts; a conflict returns a report per file.',
    promptSnippet:
      'Merge the base into a Task worktree, land it on the base, or continue or abort a merge',
    parameters: Type.Object({
      worktree: worktreeParameter,
      action: Type.Union(
        [
          Type.Literal('from_base'),
          Type.Literal('land'),
          Type.Literal('continue'),
          Type.Literal('abort'),
        ],
        { description: 'from_base, land, continue or abort.' },
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const resolved = await resolveTarget(
        ctx,
        params.worktree,
        options().worktree.dir,
      );
      if (!resolved.ok) {
        return refusal(resolved.reason);
      }
      const { target } = resolved;
      const scope = { signal: ctx.signal };
      if (target.base === undefined || target.branch === undefined) {
        return refusal(
          'this checkout is not a Task worktree with a recorded base',
        );
      }
      const busy: OperationName | undefined = await operation(
        target.cwd,
        scope,
      );
      if (params.action === 'from_base') {
        if (busy !== undefined) {
          return refusal(`a ${busy} is in progress`);
        }
        const outcome = await mergeFrom(target.cwd, target.base, scope);
        await changed(target.root);
        if (!outcome.ok) {
          return text(
            `git: merge from ${target.base} stopped\n${conflictText(await conflictReport(target.cwd, scope))}`,
          );
        }
        return text(
          `git: merged ${target.base} into ${target.branch}${await hint(target, ctx.signal)}`,
        );
      }
      if (params.action === 'continue') {
        if (busy !== 'merge') {
          return refusal('no merge is in progress');
        }
        const report = await conflictReport(target.cwd, scope);
        if (report.files.length > 0) {
          return refusal(
            `${report.files.length} file(s) still conflict: ${report.files.map((f) => f.path).join(', ')}`,
          );
        }
        const outcome = await continueOperation(target.cwd, 'merge', scope);
        if (!outcome.ok) {
          return refusal(outcome.error);
        }
        await changed(target.root);
        return text(`git: merge completed${await hint(target, ctx.signal)}`);
      }
      if (params.action === 'abort') {
        if (busy !== 'merge') {
          return refusal('no merge is in progress');
        }
        if (
          !(await confirmed(
            ctx,
            'Abort the merge?',
            'The merge is cancelled and its resolutions are lost.',
            'abort merge',
          ))
        ) {
          return refusal('the abort needs the user to confirm');
        }
        const outcome = await abortOperation(target.cwd, 'merge', scope);
        await changed(target.root);
        return outcome.ok ? text('git: merge aborted') : refusal(outcome.error);
      }
      if (busy !== undefined) {
        return refusal(`a ${busy} is in progress`);
      }
      const plan = await landPlan(
        target.root,
        target.branch,
        target.base,
        scope,
      );
      if (!plan.ok) {
        return refusal(plan.reason);
      }
      const approved = await confirmed(
        ctx,
        `Land ${target.branch} on ${target.base}?`,
        `${plan.commits} commit(s) fast-forward ${target.base}${plan.baseCheckout === undefined ? ' (the ref is moved)' : ` in ${plan.baseCheckout}`}.`,
        `land ${target.branch} on ${target.base}`,
      );
      if (!approved) {
        return refusal('landing needs the user to confirm');
      }
      const outcome = await land(target.root, plan, scope);
      await changed(target.root);
      return outcome.ok
        ? text(`git: landed ${plan.commits} commit(s) on ${target.base}`)
        : refusal(outcome.error);
    },
  });

  async function undoLastRebase(
    ctx: ExtensionToolContext,
    target: Target,
    scope: { signal: AbortSignal | undefined },
  ): Promise<TextResult> {
    if (target.branch === undefined) {
      return refusal('no branch to undo');
    }
    const ref = await latestBackup(target.cwd, APP_NAME, target.branch, scope);
    if (ref === undefined) {
      return refusal(`no backup ref for ${target.branch}`);
    }
    if (
      !(await confirmed(
        ctx,
        `Undo the rebase of ${target.branch}?`,
        `${target.branch} returns to ${ref}.`,
        `undo rebase of ${target.branch}`,
      ))
    ) {
      return refusal('the undo needs the user to confirm');
    }
    const outcome = await undoRebase(target.cwd, ref, scope);
    await changed(target.root);
    return outcome.ok
      ? text(`git: ${target.branch} is back at ${ref}`)
      : refusal(outcome.error);
  }

  pi.registerTool({
    name: 'git_rebase',
    label: 'Git rebase',
    description:
      'Replay a Task branch onto its base (onto_base), optionally with autosquash. A backup ref is recorded first (git.rebase.backupRefs). Commits already on a remote need the user to confirm. continue, skip and abort act on a rebase that stopped on conflicts; undo returns the branch to its last backup (asks the user). A conflict returns a report per file.',
    promptSnippet:
      'Rebase a Task branch onto its base, continue or abort a stopped rebase, or undo one',
    parameters: Type.Object({
      worktree: worktreeParameter,
      action: Type.Union(
        [
          Type.Literal('onto_base'),
          Type.Literal('continue'),
          Type.Literal('skip'),
          Type.Literal('abort'),
          Type.Literal('undo'),
        ],
        { description: 'onto_base, continue, skip, abort or undo.' },
      ),
      autosquash: Type.Optional(
        Type.Boolean({
          description: 'onto_base: squash fixup! and squash! commits.',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const resolved = await resolveTarget(
        ctx,
        params.worktree,
        options().worktree.dir,
      );
      if (!resolved.ok) {
        return refusal(resolved.reason);
      }
      const { target } = resolved;
      const scope = { signal: ctx.signal };
      const busy = await operation(target.cwd, scope);
      if (params.action === 'undo') {
        return undoLastRebase(ctx, target, scope);
      }
      if (params.action === 'onto_base') {
        if (busy !== undefined) {
          return refusal(`a ${busy} is in progress`);
        }
        if (target.base === undefined || target.branch === undefined) {
          return refusal('this checkout has no recorded base to rebase onto');
        }
        const position = await taskState(
          target.root,
          target.cwd,
          target.branch,
          target.base,
          scope,
        );
        if (position.behind === 0) {
          return text(
            `git: nothing to rebase: ${target.branch} already contains ${target.base}`,
          );
        }
        const plan = await rebasePlan(target.cwd, target.base, scope);
        if (plan.published > 0) {
          const approved = await confirmed(
            ctx,
            `Rewrite ${plan.published} published commit(s)?`,
            `${plan.published} of the ${plan.commits} commit(s) to replay are already on a remote; rebasing rewrites them.`,
            `rebase ${target.branch} with published commits`,
          );
          if (!approved) {
            return refusal(
              'the rebase rewrites published commits and needs the user to confirm',
            );
          }
        }
        if (options().rebase.backupRefs) {
          const backup = await makeBackup(
            target.cwd,
            backupRef(APP_NAME, target.branch),
            scope,
          );
          if (!backup.ok) {
            return refusal(`no backup was recorded: ${backup.error}`);
          }
        }
        const outcome = await rebaseOnto(
          target.cwd,
          target.base,
          params.autosquash === true,
          scope,
        );
        await changed(target.root);
        if (!outcome.ok) {
          return text(
            `git: rebase onto ${target.base} stopped\n${conflictText(await conflictReport(target.cwd, scope))}`,
          );
        }
        return text(
          `git: rebased ${target.branch} onto ${target.base}${await hint(target, ctx.signal)}`,
        );
      }
      if (busy !== 'rebase') {
        return refusal('no rebase is in progress');
      }
      if (params.action === 'continue') {
        const report = await conflictReport(target.cwd, scope);
        if (report.files.length > 0) {
          return refusal(
            `${report.files.length} file(s) still conflict: ${report.files.map((f) => f.path).join(', ')}`,
          );
        }
        const outcome = await continueRebase(target.cwd, scope);
        await changed(target.root);
        if (!outcome.ok) {
          return text(
            `git: rebase stopped again\n${conflictText(await conflictReport(target.cwd, scope))}`,
          );
        }
        return text(`git: rebase completed${await hint(target, ctx.signal)}`);
      }
      const verb =
        params.action === 'skip' ? 'skip this commit' : 'abort the rebase';
      if (
        !(await confirmed(
          ctx,
          `Git rebase: ${verb}?`,
          'Work in this step is discarded.',
          verb,
        ))
      ) {
        return refusal(`${verb} needs the user to confirm`);
      }
      const outcome =
        params.action === 'skip'
          ? await skipCurrent(target.cwd, scope)
          : await abortRebase(target.cwd, scope);
      await changed(target.root);
      return outcome.ok ? text(`git: ${verb} done`) : refusal(outcome.error);
    },
  });
}
