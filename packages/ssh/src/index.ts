import { defineExtensionConfig } from '@devastion/config/extension';
import { statusText } from '@devastion/ui/display';
import {
  createBashToolDefinition,
  createEditToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
  ToolDefinition,
} from '@earendil-works/pi-coding-agent';
import type { TSchema } from 'typebox';
import { name, schema } from './config.ts';
import {
  bashOperations,
  editOperations,
  readOperations,
  sshExec,
  writeOperations,
} from './remote.ts';
import type { Remote } from './remote.ts';
import { parseTarget } from './target.ts';

const FLAG = 'ssh';
const STATUS = 'ssh';
const REMOTE_TOOLS = new Set(['read', 'write', 'edit', 'bash']);

type MakeTool<P extends TSchema, D, S, O> = (
  cwd: string,
  options?: { operations?: O },
) => ToolDefinition<P, D, S>;

export default function ssh(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, { name, schema });
  if (!config.get().enabled) {
    return;
  }

  let remote: Remote | undefined;
  let failure: string | undefined;

  function routed<P extends TSchema, D, S, O>(
    make: MakeTool<P, D, S, O>,
    operations: (target: Remote) => O,
  ): ToolDefinition<P, D, S> {
    return {
      ...make(process.cwd()),
      execute(toolCallId, params, signal, onUpdate, ctx) {
        const tool = remote
          ? make(ctx.cwd, { operations: operations(remote) })
          : make(ctx.cwd);
        return tool.execute(toolCallId, params, signal, onUpdate, ctx);
      },
    };
  }

  pi.registerFlag(FLAG, {
    description:
      'Run read, write, edit and bash on a remote host: user@host or user@host:/path',
    type: 'string',
  });

  pi.registerTool(routed(createReadToolDefinition, readOperations));
  pi.registerTool(routed(createWriteToolDefinition, writeOperations));
  pi.registerTool(routed(createEditToolDefinition, editOperations));
  pi.registerTool(routed(createBashToolDefinition, bashOperations));

  async function connect(
    argument: string,
    ctx: ExtensionContext,
  ): Promise<void> {
    const target = parseTarget(argument);
    if (!target) {
      throw new Error(
        `--ssh ${argument}: expected user@host or user@host:/absolute/path`,
      );
    }
    const cwd =
      target.path ?? (await sshExec(target.host, 'pwd')).toString().trim();
    remote = { host: target.host, cwd, localCwd: ctx.cwd };
    if (ctx.hasUI) {
      ctx.ui.setStatus(
        STATUS,
        statusText(ctx.ui.theme, `ssh ${target.host}:${cwd}`),
      );
    }
  }

  pi.on('session_start', async (_event, ctx) => {
    const argument = pi.getFlag(FLAG);
    if (typeof argument === 'string' && argument !== '') {
      try {
        await connect(argument, ctx);
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
        throw error;
      }
    }
  });

  pi.on('session_shutdown', () => {
    remote = undefined;
    failure = undefined;
  });

  pi.on('user_bash', () =>
    remote ? { operations: bashOperations(remote) } : undefined,
  );

  pi.on('before_agent_start', (event) => {
    if (remote) {
      event.systemPromptOptions.cwd = `${remote.cwd} (on ${remote.host} over SSH)`;
    }
  });

  pi.on('tool_call', (event) => {
    if (failure !== undefined) {
      return {
        block: true,
        reason: `SSH mode did not start, so no tool runs: ${failure}`,
      };
    }
    if (
      !remote ||
      REMOTE_TOOLS.has(event.toolName) ||
      config.get().localTools.includes(event.toolName)
    ) {
      return undefined;
    }
    return {
      block: true,
      reason: `SSH mode: ${event.toolName} would act on the local machine, not ${remote.host}, so it was not run. Use bash, which runs on ${remote.host}.`,
    };
  });
}
