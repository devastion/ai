/* oxlint-disable new-cap -- TypeBox builders are capitalised functions */
import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import type { Static } from 'typebox';

import type { Outcome, ProcessManager } from './manager.ts';
import { fail } from './outcomes.ts';

export const TOOL_NAME = 'process';

export const CWD_REFUSED =
  'cwd is only accepted by start and by restart with a command; other actions use the stored cwd';

export const DESCRIPTION =
  'Run and manage background processes (dev servers, watchers). Use start with a ready check, then logs to read output. Use bash for commands that finish on their own. Everything you start is stopped when the session ends.';

const ACTIONS = ['start', 'logs', 'send', 'stop', 'restart', 'list'] as const;

const ACTION = Type.Union(
  ACTIONS.map((action) => Type.Literal(action)),
  { description: 'What to do' },
);
const READY = Type.Object(
  {
    pattern: Type.Optional(Type.String({ description: 'Regex a log line must match' })),
    port: Type.Optional(Type.Number({ description: 'TCP port that must accept connections' })),
    timeoutSec: Type.Optional(
      Type.Number({ description: 'Seconds to wait (default 60, max 600)' }),
    ),
  },
  { description: 'Ready check (start, restart)' },
);
const SINCE = Type.Union([Type.Literal('last'), Type.Literal('start')], {
  description: 'logs: after your previous logs call (default) or from the start',
});

function text(
  description: string,
): ReturnType<typeof Type.Optional<ReturnType<typeof Type.String>>> {
  return Type.Optional(Type.String({ description }));
}

export const ProcessParams = Type.Object({
  action: ACTION,
  name: text('Process name, kebab-case, 1-32 characters (all but list)'),
  command: text('Shell command (start; optional on restart)'),
  cwd: text('Working directory inside the project (start)'),
  ready: Type.Optional(READY),
  lines: Type.Optional(Type.Number({ description: 'Log lines to return (default 50, max 400)' })),
  since: Type.Optional(SINCE),
  filter: text('Regex; only matching log lines (logs)'),
  input: text('Line to write to stdin (send)'),
});

export type ProcessParamsValue = Static<typeof ProcessParams>;

function dispatch(
  manager: ProcessManager,
  params: ProcessParamsValue,
  root: string,
  signal: AbortSignal | undefined,
): Outcome | Promise<Outcome> {
  const { name, command, cwd, ready } = params;
  switch (params.action) {
    case 'start': {
      return manager.start({ name, command, cwd, ready, root }, signal);
    }
    case 'restart': {
      return manager.restart({ name, command, cwd, ready, root }, signal);
    }
    case 'logs': {
      return manager.logs({
        name,
        lines: params.lines,
        since: params.since,
        filter: params.filter,
      });
    }
    case 'send': {
      return manager.send({ name, input: params.input });
    }
    case 'stop': {
      return manager.stop(name);
    }
    case 'list': {
      return { text: manager.list(root), isError: false };
    }
    default: {
      return params.action satisfies never;
    }
  }
}

/** Runs one action. The caller has already checked guard support and ssh. */
export async function runAction(
  manager: ProcessManager,
  params: ProcessParamsValue,
  root: string,
  signal: AbortSignal | undefined,
): Promise<Outcome> {
  const runsInCwd =
    params.action === 'start' || (params.action === 'restart' && params.command !== undefined);
  if (params.cwd !== undefined && !runsInCwd) {
    return fail(CWD_REFUSED);
  }
  const outcome = await dispatch(manager, params, root, signal);
  return outcome;
}

export type Execute = (
  params: ProcessParamsValue,
  signal: AbortSignal | undefined,
  ctx: ExtensionToolContext,
) => Promise<Outcome>;

/** Registers the tool at load time, inactive: the extension activates it once guard answered. */
export function registerProcessTool(pi: ExtensionAPI, execute: Execute): void {
  pi.registerTool({
    name: TOOL_NAME,
    label: 'Process',
    description: DESCRIPTION,
    promptSnippet: 'process: run and manage background processes (dev servers, watchers)',
    parameters: ProcessParams,
    defaultActive: false,
    execute: async (...args) => {
      const [, params, signal, , ctx] = args;
      const outcome = await execute(params, signal, ctx);
      return {
        content: [{ type: 'text' as const, text: outcome.text }],
        details: { isError: outcome.isError },
        isError: outcome.isError,
      };
    },
  });
}
