import type {
  ExtensionAPI,
  ExtensionToolContext,
} from '@earendil-works/pi-coding-agent';
import {
  blame,
  branches,
  operation,
  diffPatch,
  diffStat,
  listTasks,
  log,
  repoInfo,
  show,
  status,
} from '@devastion/git';
import { Type } from 'typebox';
import type { GitOptions } from '../config.ts';
import {
  blameText,
  branchText,
  cap,
  commitLine,
  statsText,
  statusText,
} from './format.ts';
import type { Caps } from './format.ts';
import { createPublisher } from './events.ts';
import { registerWriteTools } from './write-tools.ts';
import { registerWorktreeTool } from './worktree.ts';

const parameters = {
  worktree: Type.Optional(
    Type.String({
      description:
        'A Task worktree slug (see the worktree tool). Empty: the checkout the session runs in.',
    }),
  ),
};

const pathsParameter = Type.Optional(
  Type.Array(Type.String(), {
    description: 'Limit to these paths, relative to the repository root.',
  }),
);

interface TextResult {
  content: Array<{ type: 'text'; text: string }>;
  details: undefined;
}

function text(value: string): TextResult {
  return { content: [{ type: 'text', text: value }], details: undefined };
}

function refusal(reason: string): TextResult {
  return text(`git: ${reason}`);
}

function isOption(revision: string | undefined): boolean {
  return revision !== undefined && revision.startsWith('-');
}

async function resolveCwd(
  ctx: ExtensionToolContext,
  worktree: string | undefined,
  dir: string,
): Promise<{ ok: true; cwd: string } | { ok: false; reason: string }> {
  const info = await repoInfo(ctx.cwd, ctx.signal);
  if (!info.ok) {
    return { ok: false, reason: info.reason };
  }
  if (worktree === undefined || worktree.trim() === '') {
    return { ok: true, cwd: ctx.cwd };
  }
  const tasks = await listTasks(ctx.cwd, dir, { signal: ctx.signal });
  if (!Array.isArray(tasks)) {
    return { ok: false, reason: tasks.reason };
  }
  const task = tasks.find((t) => t.slug === worktree.trim());
  if (task === undefined) {
    return {
      ok: false,
      reason: `no Task worktree "${worktree}"; the worktree tool lists them`,
    };
  }
  if (task.missing) {
    return {
      ok: false,
      reason: `the Task worktree "${worktree}" is missing on disk`,
    };
  }
  return { ok: true, cwd: task.path };
}

export function registerGit(pi: ExtensionAPI, options: () => GitOptions): void {
  const publisher = createPublisher(pi);
  const changed = async (root: string): Promise<void> => {
    publisher.changed(root, 'git', undefined);
    await publisher.refresh(root);
  };
  pi.on('session_start', (_event, ctx) => {
    void publisher.refresh(ctx.cwd);
  });
  pi.on('tool_result', (event, ctx) => {
    if (
      !event.isError &&
      (event.toolName === 'edit' ||
        event.toolName === 'write' ||
        event.toolName === 'bash')
    ) {
      publisher.invalidate();
      void publisher.refresh(ctx.cwd);
    }
    return undefined;
  });
  const caps = (): Caps => ({
    maxOutputBytes: options().maxOutputBytes,
    maxLines: options().maxLines,
  });

  async function scoped(
    ctx: ExtensionToolContext,
    worktree: string | undefined,
    run: (cwd: string) => Promise<TextResult>,
  ): Promise<TextResult> {
    const resolved = await resolveCwd(ctx, worktree, options().worktree.dir);
    if (!resolved.ok) {
      return refusal(resolved.reason);
    }
    return run(resolved.cwd);
  }

  pi.registerTool({
    name: 'git_status',
    label: 'Git status',
    description:
      'Branch, upstream and ahead/behind, plus the staged, unstaged, untracked and conflicted files. Pass worktree to read a Task worktree.',
    promptSnippet:
      'Read the branch and changed files of the checkout or a Task worktree',
    parameters: Type.Object(parameters),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return scoped(ctx, params.worktree, async (cwd) => {
        const result = await status(cwd, { signal: ctx.signal });
        if (!result.ok) {
          return refusal(result.error);
        }
        const task =
          params.worktree === undefined
            ? undefined
            : `task ${params.worktree} at ${cwd}`;
        const during = await operation(cwd, { signal: ctx.signal });
        return text(
          cap(
            statusText(result.value, task, during),
            caps(),
            'narrow it with git_diff',
          ),
        );
      });
    },
  });

  pi.registerTool({
    name: 'git_diff',
    label: 'Git diff',
    description:
      'Changes in the working tree, the index (staged: true) or against a revision. Shows a per-file stat, then the patch unless stat is true. Output is capped.',
    promptSnippet: 'Read the diff of the checkout or a Task worktree',
    parameters: Type.Object({
      ...parameters,
      staged: Type.Optional(
        Type.Boolean({ description: 'Diff the index against HEAD.' }),
      ),
      revision: Type.Optional(
        Type.String({ description: 'Diff against this revision, e.g. main.' }),
      ),
      paths: pathsParameter,
      stat: Type.Optional(
        Type.Boolean({ description: 'Only the per-file stat.' }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      if (isOption(params.revision)) {
        return refusal('a revision cannot start with "-"');
      }
      const revision = params.revision;
      return scoped(ctx, params.worktree, async (cwd) => {
        const scope = {
          staged: params.staged === true,
          revision,
          paths: params.paths,
        };
        const stats = await diffStat(cwd, scope, { signal: ctx.signal });
        if (!stats.ok) {
          return refusal(stats.error);
        }
        if (stats.value.length === 0) {
          return text('git: no differences');
        }
        const parts = [
          `${stats.value.length} file(s):`,
          statsText(stats.value),
        ];
        if (params.stat !== true) {
          const patch = await diffPatch(cwd, scope, { signal: ctx.signal });
          if (!patch.ok) {
            return refusal(patch.error);
          }
          parts.push(patch.value);
        }
        return text(
          cap(parts.join('\n'), caps(), 'narrow it with paths, or set stat'),
        );
      });
    },
  });

  pi.registerTool({
    name: 'git_log',
    label: 'Git log',
    description:
      'Recent commits, newest first: short hash, subject, author and date. Filter by revision, paths, author or since.',
    promptSnippet: 'Read recent commits of the checkout or a Task worktree',
    parameters: Type.Object({
      ...parameters,
      revision: Type.Optional(
        Type.String({
          description: 'Start from this revision (default HEAD).',
        }),
      ),
      paths: pathsParameter,
      limit: Type.Optional(
        Type.Integer({
          minimum: 1,
          maximum: 200,
          description: 'Most commits (default: 30).',
        }),
      ),
      author: Type.Optional(
        Type.String({ description: 'Only commits whose author matches.' }),
      ),
      since: Type.Optional(
        Type.String({
          description: 'Only commits after this date, e.g. "2 weeks ago".',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      if (isOption(params.revision)) {
        return refusal('a revision cannot start with "-"');
      }
      const revision = params.revision;
      return scoped(ctx, params.worktree, async (cwd) => {
        const result = await log(
          cwd,
          {
            ref: revision,
            paths: params.paths,
            limit: params.limit ?? 30,
            author: params.author,
            since: params.since,
          },
          { signal: ctx.signal },
        );
        if (!result.ok) {
          return refusal(result.error);
        }
        if (result.value.length === 0) {
          return text('git: no commits');
        }
        return text(
          cap(
            result.value.map(commitLine).join('\n'),
            caps(),
            'lower limit or narrow paths',
          ),
        );
      });
    },
  });

  pi.registerTool({
    name: 'git_show',
    label: 'Git show',
    description:
      'One commit: its message, per-file stat and patch (unless stat is true). Output is capped.',
    promptSnippet: 'Read one commit of the checkout or a Task worktree',
    parameters: Type.Object({
      ...parameters,
      revision: Type.String({
        description: 'The commit to show, e.g. HEAD~1 or a hash.',
      }),
      stat: Type.Optional(
        Type.Boolean({ description: 'Only the message and per-file stat.' }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      if (isOption(params.revision)) {
        return refusal('a revision cannot start with "-"');
      }
      const revision = params.revision;
      return scoped(ctx, params.worktree, async (cwd) => {
        const result = await show(cwd, revision, { signal: ctx.signal });
        if (!result.ok) {
          return refusal(result.error);
        }
        const header = `${commitLine(result.value.commit)}\n${statsText(result.value.files)}`;
        if (params.stat === true) {
          return text(cap(header, caps(), 'the stat is complete'));
        }
        const patch = await diffPatch(
          cwd,
          { staged: false, revision: `${revision}^!` },
          { signal: ctx.signal },
        );
        const body = patch.ok ? patch.value : patch.error;
        return text(
          cap(
            `${header}\n\n${body}`,
            caps(),
            'narrow it with stat or git_diff paths',
          ),
        );
      });
    },
  });

  pi.registerTool({
    name: 'git_blame',
    label: 'Git blame',
    description:
      'Who last changed each line of a file, with the short hash and author. Optionally a line range.',
    promptSnippet: 'Find which commit last changed lines of a file',
    parameters: Type.Object({
      ...parameters,
      path: Type.String({
        description: 'The file, relative to the repository root.',
      }),
      start: Type.Optional(
        Type.Integer({ minimum: 1, description: 'First line.' }),
      ),
      end: Type.Optional(
        Type.Integer({
          minimum: 1,
          description: 'Last line (default: start).',
        }),
      ),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return scoped(ctx, params.worktree, async (cwd) => {
        const result = await blame(
          cwd,
          { path: params.path, start: params.start, end: params.end },
          { signal: ctx.signal },
        );
        if (!result.ok) {
          return refusal(result.error);
        }
        return text(
          cap(blameText(result.value), caps(), 'give a start and end line'),
        );
      });
    },
  });

  pi.registerTool({
    name: 'git_branch',
    label: 'Git branches',
    description:
      'Local branches with their upstream, ahead/behind and the worktree each is checked out in.',
    promptSnippet: 'List local branches and where they are checked out',
    parameters: Type.Object(parameters),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      return scoped(ctx, params.worktree, async (cwd) => {
        const result = await branches(cwd, { signal: ctx.signal });
        if (!result.ok) {
          return refusal(result.error);
        }
        return text(
          cap(
            result.value.map(branchText).join('\n'),
            caps(),
            'the list is complete',
          ),
        );
      });
    },
  });

  registerWriteTools(pi, options, changed);
  if (options().worktree.enabled) {
    registerWorktreeTool(pi, options, changed);
  }
}
