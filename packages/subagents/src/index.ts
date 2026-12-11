// The subagent tool: runs a named Subagent definition as a Subagent, a separate run of this same Agent with its own
// context, and returns only its final result. One definition and task, or several in parallel. Options: src/config.ts;
// the definitions: agents/*.md (bundled), `<config dir>/subagents/` (user) and `<project>/<config dir>/subagents/`
// (trusted project).
import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { CONFIG_DIR_NAME, getConfigDir } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import committer from '../agents/committer.md' with { type: 'file' };
import researcher from '../agents/researcher.md' with { type: 'file' };
import reviewer from '../agents/reviewer.md' with { type: 'file' };
import scout from '../agents/scout.md' with { type: 'file' };
import { name, schema } from './config.ts';
import { loadDefinitions } from './definitions.ts';
import type { SubagentDefinition } from './definitions.ts';
import { itemText, progressText, totalUsage } from './result.ts';
import { runAll } from './run.ts';
import type { Job, RunRecord } from './run.ts';
import { childEnv, spawnChild } from './spawn.ts';

const BUNDLED = [scout, researcher, reviewer, committer];
const SUBDIR = 'subagents';

const parameters = Type.Object({
  definition: Type.Optional(
    Type.String({
      description: 'Name of the Subagent definition to run (one Subagent).',
    }),
  ),
  task: Type.Optional(
    Type.String({
      description:
        'The task for that Subagent. It starts with no context: say everything it needs.',
    }),
  ),
  tasks: Type.Optional(
    Type.Array(
      Type.Object({
        definition: Type.String({
          description: 'Name of the Subagent definition.',
        }),
        task: Type.String({
          description:
            'The task for this Subagent. It starts with no context: say everything it needs.',
        }),
      }),
      {
        description:
          'Several Subagents to run in parallel, instead of definition and task.',
      },
    ),
  ),
});

/** What the tool result carries besides the text items. */
interface SubagentDetails {
  runs: Array<{
    definition: string;
    task: string;
    status: RunRecord['status'];
    model: string | undefined;
    error: string | undefined;
    usage: RunRecord['usage'];
  }>;
  usage: RunRecord['usage'];
  failed: boolean;
}

function details(records: ReadonlyArray<RunRecord>): SubagentDetails {
  return {
    runs: records.map((r) => ({
      definition: r.definition,
      task: r.task,
      status: r.status,
      model: r.model,
      error: r.error,
      usage: r.usage,
    })),
    usage: totalUsage(records),
    failed: records.some((r) => r.status === 'failed'),
  };
}

function hasFailed(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, 'failed')?.value === true
  );
}

function describeDefinitions(
  definitions: ReadonlyArray<SubagentDefinition>,
): string {
  return definitions
    .map((definition) => `- ${definition.name}: ${definition.description}`)
    .join('\n');
}

function locations(
  ctx: Pick<ExtensionContext, 'cwd' | 'isProjectTrusted'>,
): Parameters<typeof loadDefinitions>[0] {
  return {
    bundled: BUNDLED,
    userDir: join(getConfigDir(), SUBDIR),
    projectDir: ctx.isProjectTrusted()
      ? join(ctx.cwd, CONFIG_DIR_NAME, SUBDIR)
      : undefined,
  };
}

function errorResult(text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    details: { runs: [], usage: totalUsage([]), failed: true },
  };
}

export default function subagents(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });

  // The tool result hook is where a tool marks its result as an error.
  pi.on('tool_result', (event) => {
    if (event.toolName === 'subagent' && hasFailed(event.details)) {
      return { isError: true };
    }
    return undefined;
  });

  /** (Re)registers the tool; its description lists the definitions available now. */
  const register = (definitions: ReadonlyArray<SubagentDefinition>): void => {
    pi.registerTool({
      name: 'subagent',
      label: 'Subagent',
      description: [
        'Run a task in a Subagent: a separate run of this agent with its own context and a fixed set of tools. Only its final result comes back, so the task must say everything it needs.',
        'Give one `definition` and `task`, or `tasks` to run several in parallel.',
        `Available definitions:\n${describeDefinitions(definitions)}`,
      ].join('\n'),
      promptSnippet:
        'Delegate a search, research or review to a Subagent with its own context',
      promptGuidelines: [
        'Use subagent for searching, research and review whose intermediate output you do not need, and to get a review that is independent of your own reasoning.',
        'Run independent Subagent tasks in one call with `tasks`. A Subagent that fails comes back as an error item: retry it or continue without it.',
        'A Subagent has no user to ask. A step its safety gate asks about comes back as a block: run that step yourself.',
      ],
      parameters,
      async execute(_toolCallId, params, signal, onUpdate, ctx) {
        const options = config.get();
        const available = loadDefinitions(locations(ctx));
        const list = describeDefinitions(available);
        const requested =
          params.tasks === undefined
            ? params.definition !== undefined && params.task !== undefined
              ? [{ definition: params.definition, task: params.task }]
              : []
            : params.tasks;
        if (
          requested.length === 0 ||
          (params.tasks !== undefined &&
            (params.definition !== undefined || params.task !== undefined))
        ) {
          return errorResult(
            `Give either \`definition\` and \`task\`, or \`tasks\`.\nAvailable definitions:\n${list}`,
          );
        }
        const jobs: Array<Job> = [];
        const unknown: Array<string> = [];
        for (const { definition: wanted, task } of requested) {
          const definition = available.find((d) => d.name === wanted);
          if (definition === undefined) {
            unknown.push(wanted);
          } else {
            jobs.push({ definition, task });
          }
        }
        if (unknown.length > 0) {
          return errorResult(
            `Unknown Subagent definition: ${unknown.join(', ')}.\nAvailable definitions:\n${list}`,
          );
        }
        const records = await runAll(
          jobs,
          {
            spawn: spawnChild,
            cwd: ctx.cwd,
            env: childEnv(process.env),
            availableTools: pi.getAllTools().map((tool) => tool.name),
            sessionModel: ctx.model
              ? `${ctx.model.provider}/${ctx.model.id}`
              : undefined,
            aliases: options.models,
            projectTrusted: ctx.isProjectTrusted(),
            timeoutMs: options.timeoutSeconds * 1000,
            signal,
          },
          options.maxParallel,
          (current) => {
            onUpdate?.({
              content: [{ type: 'text', text: progressText(current) }],
              details: details(current),
            });
          },
        );
        return {
          content: records.map((record) => ({
            type: 'text' as const,
            text: itemText(record),
          })),
          details: details(records),
        };
      },
    });
  };

  register(
    loadDefinitions({ bundled: BUNDLED, userDir: '', projectDir: undefined }),
  );
  pi.on('session_start', (_event, ctx) => {
    register(loadDefinitions(locations(ctx)));
  });
}
