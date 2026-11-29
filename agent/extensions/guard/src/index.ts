import { join } from 'node:path';

import {
  GUARD_SUPPORT_EVENT,
  GUARD_SUPPORT_REQUEST_EVENT,
  completeSubcommands,
  emitMetric,
} from '@devastion/pi-lib';
import { CONFIG_DIR_NAME, getAgentDir } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { runGuardCommand } from './commands.ts';
import { loadConfig } from './config.ts';
import type { GuardContext } from './context.ts';
import { Interceptor, STATUS_KEY } from './intercept.ts';
import { GuardState } from './state.ts';
import { SHELL_TOOLS, asInput, findSchemaProblems } from './tools.ts';

const SUBCOMMANDS = [
  { value: 'rules', description: 'List the rules' },
  { value: 'log', description: 'Show recent decisions [n]' },
  { value: 'reload', description: 'Reload the config' },
  { value: 'pause', description: 'Pause for <minutes>' },
  { value: 'resume', description: 'Resume the guard' },
] as const;

async function reload(state: GuardState, ctx: GuardContext): Promise<readonly string[]> {
  const result = await loadConfig({
    globalPath: join(getAgentDir(), 'guard.json'),
    projectPath: ctx.isProjectTrusted() ? join(ctx.cwd, CONFIG_DIR_NAME, 'guard.json') : undefined,
  });
  state.applyLoad(result);
  for (const warning of result.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
  return result.warnings;
}

/** `guard` prevents accidents and catches common risky patterns. It is not a sandbox. */
// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function guard(pi: ExtensionAPI): void {
  const state = new GuardState();
  const interceptor = new Interceptor(
    state,
    (type, data) => {
      pi.appendEntry(type, data);
    },
    (ruleId, decision) => {
      emitMetric(pi.events, 'guard', 'decision', { ruleId, decision });
    },
  );

  // Registered at load, not in `session_start`: an extension that asks while loading or starting
  // gets the answer synchronously whatever the load order.
  pi.events.on(GUARD_SUPPORT_REQUEST_EVENT, () => {
    pi.events.emit(GUARD_SUPPORT_EVENT, { shellTools: SHELL_TOOLS });
  });

  pi.on('session_start', async (_event, ctx) => {
    state.resetSession();
    await reload(state, ctx);
    for (const problem of findSchemaProblems(pi.getAllTools())) {
      ctx.ui.notify(`guard: built-in tool schema changed (${problem})`, 'warning');
    }
    ctx.ui.setStatus(STATUS_KEY, state.statusText());
  });

  pi.on('tool_call', async (event, ctx) => {
    const outcome = await interceptor.onToolCall(event, ctx);
    return outcome;
  });

  pi.on('tool_execution_start', (event, ctx) => {
    interceptor.onExecutionStart({ ...event, input: asInput(event.args) }, ctx);
  });

  pi.registerCommand('guard', {
    description: 'Guard status; subcommands: rules, log [n], reload, pause <minutes>, resume',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await runGuardCommand(state, {
        args,
        ctx,
        reload: async (c) => {
          const warnings = await reload(state, c);
          return warnings;
        },
      });
    },
  });
}
