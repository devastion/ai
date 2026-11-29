import type {
  AgentBeforeSettleEvent,
  BoundaryResult,
  ExtensionAPI,
} from '@earendil-works/pi-coding-agent';

import { completeSchema, runSchemaCommand } from './command.ts';
import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import type { Env, Session } from './env.ts';
import { loadSchemas } from './schemas.ts';
import { followBranch, setToolActive, startSession } from './session.ts';
import { settle } from './settle.ts';
import { beginRun, decideSettle, MAX_ATTEMPTS, TOOL_NAME } from './state.ts';
import { registerTool } from './tool.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';
export { ENTRY_TYPE, TOOL_NAME } from './state.ts';

/*
 * Resolved against pi 1.7.0 docs/types:
 * - `before_agent_start` carries `messageType: 'user' | 'custom'`; only `user` starts a user run.
 * - An aborted run skips `agent_before_settle` and goes straight to `agent_settled`.
 * - `registerTool` works after startup; `defaultActive: false` keeps a (re-)registered tool out of
 *   the active set until `setActiveTools` names it.
 * - Pi validates the arguments before `execute`; the check in `execute` is defensive.
 */

const REMINDER = "You haven't called structured_output. Call it now with the final result.";

function emptySession(): Session {
  const nothing = {
    list: (): string[] => [],
    read: (): undefined => undefined,
    size: (): undefined => undefined,
  };
  return {
    selected: undefined,
    loaded: loadSchemas(nothing, { globalDir: '' }),
    outPath: undefined,
    run: beginRun(),
    flagFailed: false,
    warned: undefined,
  };
}

/** One reminder per user run, as a continuation (same pattern as verify-gate). */
function remind(session: Session, event: AgentBeforeSettleEvent): BoundaryResult | undefined {
  const { run } = session;
  if (run.schema === undefined || event.outcome !== 'completed' || decideSettle(run) !== 'remind') {
    return undefined;
  }
  run.reminded = true;
  return {
    continue: true,
    entries: [
      ...event.entries,
      { type: 'custom_message', customType: 'structured-output', content: REMINDER, display: true },
    ],
  };
}

/**
 * Ends a run with output that matches a JSON Schema, through the `structured_output` tool.
 * `--schema` or `/schema` selects the schema; `--structured-out` writes the outcome to a file.
 */
export function createStructuredOutput(pi: ExtensionAPI, deps: Deps): void {
  const session = emptySession();
  const env: Env = { pi, deps, session };

  pi.registerFlag('schema', {
    description: 'Require the final result to match a schema: a name or the path to a .json file',
    type: 'string',
  });
  pi.registerFlag('structured-out', {
    description: 'Write the structured output result (JSON) to this path when the run settles',
    type: 'string',
  });
  // Registered inactive on first registration so results of earlier runs still render in a resumed
  // session; a re-registration keeps the active state.
  registerTool(env);

  pi.on('session_start', (event, ctx) => {
    startSession(env, event, ctx);
  });
  pi.on('session_tree', (_event, ctx) => {
    followBranch(env, ctx);
  });
  pi.on('before_agent_start', (event) => {
    if (event.messageType === 'user') {
      session.run = beginRun(session.selected?.name, session.selected);
      // A mid-run /schema left the tool on the old schema; the new run starts with the selection.
      if (session.selected !== undefined) {
        registerTool(env, session.selected);
      }
      setToolActive(pi, session.selected !== undefined);
    }
  });
  pi.on('tool_execution_end', (event) => {
    if (event.toolName === TOOL_NAME && event.isError && session.run.schema !== undefined) {
      session.run.attempts += 1;
      if (session.run.attempts >= MAX_ATTEMPTS) {
        setToolActive(pi, false);
      }
    }
  });
  pi.on('agent_before_settle', (event) => remind(session, event));
  pi.on('agent_settled', (event, ctx) => {
    const hadSchema = session.run.schema !== undefined;
    settle(env, ctx, event.aborted);
    if (hadSchema) {
      // Apply what a mid-run /schema chose while the run kept its own schema.
      const { selected } = session;
      registerTool(env, selected);
      setToolActive(pi, selected !== undefined);
    }
  });

  pi.registerCommand('schema', {
    description: 'Structured output: /schema [name|path.json|off|show [name]]',
    getArgumentCompletions: (prefix) => completeSchema(session, prefix),
    handler: async (args, ctx) => {
      await Promise.resolve();
      runSchemaCommand(env, args, ctx);
    },
  });
}

/** Makes a run end with schema-conforming output. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function structuredOutput(pi: ExtensionAPI): void {
  createStructuredOutput(pi, realDeps());
}
