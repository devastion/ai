import { accessSync, constants } from 'node:fs';
import { join, relative } from 'node:path';
import {
  backupRef,
  conflictReport,
  createWorktree,
  isRisky,
  land,
  landPlan,
  listTasks,
  makeBackup,
  mergeFrom,
  nextStep,
  planCreate,
  rebaseOnto,
  recordBase,
  removalRisk,
  removeWorktree,
  repoInfo,
  taskBase,
  taskState,
} from '@devastion/git';
import type { CreatePlan, RemovalRisk, TaskWorktree } from '@devastion/git';
import { createDialogs } from '@devastion/ui/dialogs';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionToolContext,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { GitOptions } from '../config.ts';
import { conflictText } from './format.ts';
import { mainRootOf, text } from './shared.ts';

const SETUP_SCRIPT = 'scripts/setup.sh';
const TAIL_CHARS = 1500;

type Setup = { command: string; detected: boolean } | undefined;

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function setupCommand(
  options: GitOptions['worktree'],
  plan: CreatePlan,
): Setup {
  if (options.setup !== '') {
    return { command: options.setup, detected: false };
  }
  return isExecutable(join(plan.path, SETUP_SCRIPT))
    ? { command: `./${SETUP_SCRIPT}`, detected: true }
    : undefined;
}

function outputText(content: ReadonlyArray<unknown>): string {
  return content
    .map((part) =>
      typeof part === 'object' &&
      part !== null &&
      'text' in part &&
      typeof part.text === 'string'
        ? part.text
        : '',
    )
    .join('\n')
    .trim();
}

async function runInTask(
  ctx: ExtensionToolContext,
  path: string,
  command: string,
): Promise<{ isError: boolean; output: string } | undefined> {
  if (!ctx.tools.some((tool) => tool.name === 'bash')) {
    return undefined;
  }
  const outcome = await ctx.executeTool(
    'bash',
    { command: `cd ${shellQuote(path)} && ${command}` },
    { signal: ctx.signal },
  );
  return {
    isError: outcome.isError,
    output: outputText(outcome.result.content),
  };
}

function startCommands(ctx: ExtensionToolContext, path: string): string {
  const cd = `cd ${shellQuote(path)} && ${APP_NAME}`;
  const session = ctx.sessionManager.getSessionFile();
  return [
    'Give the user these commands to start the agent there:',
    ...(session === undefined
      ? []
      : [`  with this conversation: ${cd} --fork ${shellQuote(session)}`]),
    `  fresh: ${cd}`,
  ].join('\n');
}

function taskLine(cwd: string, task: TaskWorktree, dirty: boolean): string {
  const state = task.missing ? 'missing' : dirty ? 'dirty' : 'clean';
  return `${task.slug}: ${task.branch ?? '(detached)'}, ${state}, ${relative(cwd, task.path) || '.'}`;
}

function riskText(risk: RemovalRisk): string {
  return [
    ...(risk.dirty ? ['it has uncommitted changes'] : []),
    ...(risk.unmerged === undefined
      ? ['its branch could not be compared with the other branches']
      : risk.unmerged > 0
        ? [
            `its branch has ${risk.unmerged} commit(s) on no other branch or remote`,
          ]
        : []),
  ].join(' and ');
}

export function registerWorktreeTool(
  pi: ExtensionAPI,
  options: () => GitOptions,
  changed: (root: string) => Promise<void>,
): void {
  const dialogs = createDialogs(pi, 'tools');

  async function taskFor(
    ctx: ExtensionToolContext,
    slug: string,
  ): Promise<{ root: string; task: TaskWorktree } | string> {
    const info = await repoInfo(ctx.cwd, ctx.signal);
    if (!info.ok) {
      return info.reason;
    }
    const root = mainRootOf(info.commonDir);
    const tasks = await listTasks(ctx.cwd, options().worktree.dir, {
      signal: ctx.signal,
    });
    if (!Array.isArray(tasks)) {
      return tasks.reason;
    }
    const task = tasks.find((t) => t.slug === slug);
    return task === undefined
      ? `no Task worktree "${slug}"; list shows them`
      : { root, task };
  }

  async function approvedSetup(
    ctx: ExtensionToolContext,
    plan: CreatePlan,
    setup: Setup,
  ): Promise<string> {
    if (setup === undefined) {
      return 'setup: none';
    }
    if (setup.detected) {
      if (!ctx.hasUI) {
        return `setup: skipped (${setup.command}): the repo's own script runs only after the user confirms, and there is no user; run it in the worktree yourself`;
      }
      const confirmed = await dialogs.confirm(ctx, {
        title: `Run ${setup.command} in the new worktree?`,
        body: `${plan.path}\nThe repo's own setup script, found in the new worktree. Set "setup" under "git" then "worktree" in the tools options to run a command of your choice without this question.`,
        summary: `run ${setup.command}`,
        signal: ctx.signal,
      });
      if (!confirmed) {
        return `setup: skipped (${setup.command}): the user declined`;
      }
    }
    const run = await runInTask(ctx, plan.path, setup.command);
    if (run === undefined) {
      return `setup: skipped (${setup.command}): the bash tool is not available; run it in the worktree yourself`;
    }
    if (!run.isError) {
      return `setup: ${setup.command} succeeded`;
    }
    return `setup: ${setup.command} failed; the worktree is kept\n${run.output.slice(-TAIL_CHARS)}`;
  }

  async function create(
    ctx: ExtensionToolContext,
    slug: string,
    base: string | undefined,
  ): Promise<string> {
    const opts = options().worktree;
    const plan = await planCreate(ctx.cwd, opts, slug, base);
    if (!plan.ok) {
      return `worktree: not created: ${plan.reason}`;
    }
    const added = await createWorktree(ctx.cwd, plan, ctx.signal);
    if (!added.ok) {
      return `worktree: not created: git worktree add failed: ${added.stderr}`;
    }
    await recordBase(ctx.cwd, plan, ctx.signal);
    const setup = await approvedSetup(ctx, plan, setupCommand(opts, plan));
    return [
      `worktree: created ${plan.path} on branch ${plan.branch} (from ${plan.start})`,
      setup,
      startCommands(ctx, plan.path),
    ].join('\n');
  }

  async function list(ctx: ExtensionToolContext): Promise<string> {
    const tasks = await listTasks(ctx.cwd, options().worktree.dir, {
      signal: ctx.signal,
    });
    if (!Array.isArray(tasks)) {
      return `worktree: ${tasks.reason}`;
    }
    const lines = await Promise.all(
      tasks.map(async (task) =>
        taskLine(ctx.cwd, task, (await removalRisk(ctx.cwd, task)).dirty),
      ),
    );
    return [`worktree: ${tasks.length} Task worktree(s)`, ...lines].join('\n');
  }

  async function status(
    ctx: ExtensionToolContext,
    slug: string,
  ): Promise<string> {
    const found = await taskFor(ctx, slug);
    if (typeof found === 'string') {
      return `worktree: ${found}`;
    }
    const base =
      found.task.branch === undefined
        ? undefined
        : await taskBase(found.root, found.task.branch);
    const state = await taskState(
      found.root,
      found.task.path,
      found.task.branch ?? '',
      base,
      { signal: ctx.signal },
    );
    const counts =
      base === undefined
        ? ''
        : `, ahead ${state.ahead}, behind ${state.behind} of ${base}`;
    return [
      `worktree ${slug}: ${found.task.branch ?? '(detached)'}${counts}, ${state.clean ? 'clean' : 'dirty'}`,
      `next: ${nextStep(state, slug)}`,
    ].join('\n');
  }

  async function remove(
    ctx: ExtensionToolContext,
    slug: string,
  ): Promise<string> {
    const found = await taskFor(ctx, slug);
    if (typeof found === 'string') {
      return `worktree: ${found}`;
    }
    const { task } = found;
    const inside = relative(task.path, ctx.cwd);
    if (!inside.startsWith('..') && !inside.startsWith('/')) {
      return `worktree: not removed: this session runs inside ${task.path}`;
    }
    const risk = await removalRisk(ctx.cwd, task);
    if (isRisky(risk)) {
      if (!ctx.hasUI) {
        return `worktree: not removed: ${riskText(risk)}, and there is no user to confirm`;
      }
      const confirmed = await dialogs.confirm(ctx, {
        title: `Remove the Task worktree ${slug}?`,
        body: `${task.path}: ${riskText(risk)}. The branch ${task.branch ?? ''} is kept.`,
        summary: `remove worktree ${slug}`,
        signal: ctx.signal,
      });
      if (!confirmed) {
        return `worktree: not removed: the user declined (${riskText(risk)})`;
      }
    }
    const removed = await removeWorktree(ctx.cwd, task, risk.dirty);
    if (!removed.ok) {
      return `worktree: not removed: ${removed.stderr}`;
    }
    return `worktree: removed ${task.path}; branch ${task.branch ?? '(detached)'} is kept`;
  }

  async function finish(
    ctx: ExtensionToolContext,
    slug: string,
    checked: boolean,
  ): Promise<string> {
    const found = await taskFor(ctx, slug);
    if (typeof found === 'string') {
      return `finish stopped: ${found}`;
    }
    const { root, task } = found;
    const stop = (step: string, why: string): string =>
      `finish stopped at ${step}: ${why}\nresume: git_worktree finish ${slug}`;
    if (task.branch === undefined || task.missing) {
      return stop('start', 'the worktree has no branch or is missing on disk');
    }
    const base = await taskBase(root, task.branch);
    if (base === undefined) {
      return stop(
        'start',
        `branch ${task.branch} has no recorded base; create it with git_worktree create and a base`,
      );
    }
    const state = await taskState(root, task.path, task.branch, base, {
      signal: ctx.signal,
    });
    if (state.operation !== undefined) {
      return stop(
        'rebase or merge',
        `a ${state.operation} is in progress; ${nextStep(state, slug)}`,
      );
    }
    if (!state.clean) {
      return stop(
        'commit',
        'uncommitted changes; commit them with git_commit first',
      );
    }
    if (!state.landed && state.behind > 0) {
      const backup = options().rebase.backupRefs
        ? await makeBackup(task.path, backupRef(APP_NAME, task.branch))
        : { ok: true as const };
      if (!backup.ok) {
        return stop('update', `cannot record a backup: ${backup.error}`);
      }
      const update =
        state.published > 0
          ? await mergeFrom(task.path, base, { signal: ctx.signal })
          : await rebaseOnto(task.path, base, false, { signal: ctx.signal });
      if (!update.ok) {
        return stop(
          'update',
          `${update.error}\n${conflictText(await conflictReport(task.path, { signal: ctx.signal }))}`,
        );
      }
    }
    if (!state.landed && !checked) {
      const checks = options().finish.checks;
      if (checks === '') {
        return stop(
          'checks',
          'run the project checks in the worktree, then call git_worktree finish again with checked: true',
        );
      }
      const run = await runInTask(ctx, task.path, checks);
      if (run === undefined) {
        return stop(
          'checks',
          'the bash tool is not available; run the checks in the worktree and pass checked: true',
        );
      }
      if (run.isError) {
        return stop(
          'checks',
          `${checks} failed\n${run.output.slice(-TAIL_CHARS)}`,
        );
      }
    }
    if (!state.landed) {
      const plan = await landPlan(root, task.branch, base, {
        signal: ctx.signal,
      });
      if (!plan.ok) {
        return stop('land', plan.reason);
      }
      if (!ctx.hasUI) {
        return stop(
          'land',
          `landing ${plan.commits} commit(s) on ${base} needs the user to confirm, and there is no user`,
        );
      }
      const confirmed = await dialogs.confirm(ctx, {
        title: `Land ${task.branch} on ${base}?`,
        body: `${plan.commits} commit(s) fast-forward ${base}${plan.baseCheckout === undefined ? ' (the ref is moved)' : ` in ${plan.baseCheckout}`}.`,
        summary: `land ${task.branch} on ${base}`,
        signal: ctx.signal,
      });
      if (!confirmed) {
        return stop('land', 'the user declined');
      }
      const landed = await land(root, plan, { signal: ctx.signal });
      if (!landed.ok) {
        return stop('land', landed.error);
      }
      await changed(root);
    }
    const risk = await removalRisk(root, task);
    if (isRisky(risk) && !ctx.hasUI) {
      return stop(
        'remove',
        `${riskText(risk)}; the worktree is landed, remove it when the user is there`,
      );
    }
    if (isRisky(risk)) {
      const confirmed = await dialogs.confirm(ctx, {
        title: `Remove the Task worktree ${slug}?`,
        body: `${task.path}: ${riskText(risk)}. The branch ${task.branch} is kept.`,
        summary: `remove worktree ${slug}`,
        signal: ctx.signal,
      });
      if (!confirmed) {
        return stop('remove', 'the user declined');
      }
    }
    const removed = await removeWorktree(root, task, risk.dirty);
    if (!removed.ok) {
      return stop('remove', removed.stderr);
    }
    return `finish: landed ${task.branch} on ${base} and removed ${task.path}; the branch is kept`;
  }

  pi.registerTool({
    name: 'git_worktree',
    label: 'Git worktree',
    description:
      'Task worktrees: one git worktree and branch per task. create makes one from HEAD (or base) and records the base; list shows each with branch and state; status reports ahead/behind and the next step; remove deletes one and keeps its branch, asking when it has uncommitted changes or unmerged commits; finish runs rebase or merge from the base, the checks, the land and the removal, stopping at the first step that needs the agent and saying how to resume.',
    promptSnippet: 'Create, inspect, finish and remove Task worktrees',
    promptGuidelines: [
      'Task lifecycle: git_worktree create, work in the worktree (pass worktree: <slug> to the git tools or start the agent there), git_stage and git_commit, then git_worktree finish, which updates from the base, runs the checks, lands and removes.',
      'Never land a worktree whose checks fail, and never use bash for an operation a git_* tool covers.',
    ],
    parameters: Type.Object({
      action: Type.Union(
        [
          Type.Literal('create'),
          Type.Literal('list'),
          Type.Literal('status'),
          Type.Literal('remove'),
          Type.Literal('finish'),
        ],
        { description: 'create, list, status, remove, or finish.' },
      ),
      slug: Type.Optional(
        Type.String({
          description:
            'The task name for create, status, remove and finish: letters, digits, ".", "_" and "-".',
        }),
      ),
      base: Type.Optional(
        Type.String({
          description:
            'create: the branch or commit to start from (default: HEAD).',
        }),
      ),
      checked: Type.Optional(
        Type.Boolean({
          description:
            'finish: true once the project checks passed in the worktree.',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      if (params.action === 'list') {
        return text(await list(ctx));
      }
      const slug = params.slug?.trim() ?? '';
      if (slug === '') {
        return text(`worktree: slug is required for ${params.action}`);
      }
      switch (params.action) {
        case 'create':
          return text(await create(ctx, slug, params.base));
        case 'status':
          return text(await status(ctx, slug));
        case 'remove':
          return text(await remove(ctx, slug));
        case 'finish':
          return text(await finish(ctx, slug, params.checked === true));
      }
    },
  });
}
