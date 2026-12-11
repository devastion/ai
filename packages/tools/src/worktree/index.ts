import { accessSync, constants } from 'node:fs';
import { join, relative } from 'node:path';
import { createDialogs } from '@devastion/ui/dialogs';
import { APP_NAME } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionToolContext,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { WorktreeOptions } from '../config.ts';
import {
  createWorktree,
  isRisky,
  listTasks,
  planCreate,
  removalRisk,
  removeWorktree,
} from './tasks.ts';
import type { CreatePlan, RemovalRisk, TaskWorktree } from './tasks.ts';

const SETUP_SCRIPT = 'scripts/setup.sh';
const TAIL_CHARS = 1500;

const parameters = Type.Object({
  action: Type.Union(
    [Type.Literal('create'), Type.Literal('list'), Type.Literal('remove')],
    {
      description:
        'create: a new Task worktree and branch from the current HEAD (slug). list: every Task worktree. remove: delete a Task worktree, keeping its branch (slug).',
    },
  ),
  slug: Type.Optional(
    Type.String({
      description:
        'The task name, for create and remove: letters, digits, ".", "_" and "-".',
    }),
  ),
});

interface TextContent {
  type: 'text';
  text: string;
}

interface WorktreeResult {
  content: Array<TextContent>;
  details: undefined;
}

function result(value: string): WorktreeResult {
  return { content: [{ type: 'text', text: value }], details: undefined };
}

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

type Setup = { command: string; detected: boolean } | undefined;

function setupCommand(options: WorktreeOptions, plan: CreatePlan): Setup {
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

async function runSetup(
  ctx: ExtensionToolContext,
  plan: CreatePlan,
  command: string | undefined,
  signal: AbortSignal | undefined,
): Promise<string> {
  if (command === undefined) {
    return 'setup: none';
  }
  if (!ctx.tools.some((tool) => tool.name === 'bash')) {
    return `setup: skipped (${command}): the bash tool is not available; run it in the worktree yourself`;
  }
  const outcome = await ctx.executeTool(
    'bash',
    { command: `cd ${shellQuote(plan.path)} && ${command}` },
    { signal },
  );
  if (!outcome.isError) {
    return `setup: ${command} succeeded`;
  }
  const output = outputText(outcome.result.content);
  return `setup: ${command} failed; the worktree is kept\n${output.slice(-TAIL_CHARS)}`;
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

export function registerWorktree(
  pi: ExtensionAPI,
  options: () => WorktreeOptions,
): void {
  const dialogs = createDialogs(pi, 'tools');

  async function approvedSetup(
    ctx: ExtensionToolContext,
    plan: CreatePlan,
    setup: Setup,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    if (setup?.detected === true) {
      if (!ctx.hasUI) {
        return `setup: skipped (${setup.command}): the repo's own script runs only after the user confirms, and there is no user; run it in the worktree yourself`;
      }
      const confirmed = await dialogs.confirm(ctx, {
        title: `Run ${setup.command} in the new worktree?`,
        body: `${plan.path}\nThe repo's own setup script, found in the new worktree. Set "setup" under "worktree" in the tools options to run a command of your choice without this question.`,
        summary: `run ${setup.command}`,
        signal,
      });
      if (!confirmed) {
        return `setup: skipped (${setup.command}): the user declined`;
      }
    }
    return runSetup(ctx, plan, setup?.command, signal);
  }

  async function create(
    ctx: ExtensionToolContext,
    slug: string,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    const opts = options();
    const plan = await planCreate(ctx.cwd, opts, slug);
    if (!plan.ok) {
      return `worktree: not created: ${plan.reason}`;
    }
    const added = await createWorktree(ctx.cwd, plan, signal);
    if (!added.ok) {
      return `worktree: not created: git worktree add failed: ${added.stderr}`;
    }
    const setup = await approvedSetup(
      ctx,
      plan,
      setupCommand(opts, plan),
      signal,
    );
    return [
      `worktree: created ${plan.path} on branch ${plan.branch} (from the current HEAD)`,
      setup,
      startCommands(ctx, plan.path),
    ].join('\n');
  }

  async function list(ctx: ExtensionToolContext): Promise<string> {
    const tasks = await listTasks(ctx.cwd, options().dir);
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

  async function remove(
    ctx: ExtensionToolContext,
    slug: string,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    const tasks = await listTasks(ctx.cwd, options().dir);
    if (!Array.isArray(tasks)) {
      return `worktree: ${tasks.reason}`;
    }
    const task = tasks.find((t) => t.slug === slug);
    if (task === undefined) {
      return `worktree: no Task worktree "${slug}"; list shows them`;
    }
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
        signal,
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

  pi.registerTool({
    name: 'worktree',
    label: 'Worktree',
    description:
      'Task worktrees: one git worktree and branch per task, under the repo worktree directory. create makes one from the current HEAD, runs the setup command and returns the commands that start the agent there (it does not move this session); list shows each with branch and state; remove deletes one and keeps its branch, asking the user first when it has uncommitted changes or unmerged commits.',
    promptSnippet: 'Create, list and remove Task worktrees',
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (params.action === 'list') {
        return result(await list(ctx));
      }
      const slug = params.slug?.trim();
      if (!slug) {
        return result(`worktree: slug is required for ${params.action}`);
      }
      return result(
        params.action === 'create'
          ? await create(ctx, slug, signal)
          : await remove(ctx, slug, signal),
      );
    },
  });
}
