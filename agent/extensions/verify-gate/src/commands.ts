import { completeSubcommands } from '@devastion/pi-lib';
import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { execute, resolveCommands } from './gate.ts';
import type { Env, Resolved } from './gate.ts';
import { isActive, updateStatus } from './state.ts';
import type { State } from './state.ts';

const SUBCOMMANDS = [
  { value: 'run', description: 'Run the verify commands now' },
  { value: 'on', description: 'Enable the gate' },
  { value: 'off', description: 'Disable the gate' },
] as const;

function onOff(state: State): string {
  if (state.ssh) {
    return 'off (ssh)';
  }
  if (!state.config.enabled) {
    return 'off (config)';
  }
  return state.userOff ? 'off (session)' : 'on';
}

function describeState(state: State, resolved: Resolved): string {
  const commands =
    resolved.commands.length === 0
      ? '  none'
      : resolved.commands.map((spec) => `  ${spec.name}: ${spec.cmd.join(' ')}`).join('\n');
  return [
    `verify-gate: ${onOff(state)}`,
    `commands (${resolved.source}):`,
    commands,
    `maxRounds: ${String(state.config.maxRounds)}`,
    `last result: ${state.last}`,
  ].join('\n');
}

/** Runs the checks now. The result is shown to the user only and never continues the agent. */
async function runNow(env: Env, ctx: ExtensionCommandContext): Promise<void> {
  if (!isActive(env.state)) {
    ctx.ui.notify('verify-gate is off', 'info');
    return;
  }
  const outcome = await execute(env, ctx, resolveCommands(env, ctx).commands);
  if (outcome.kind === 'fail') {
    const { name, exit, log, output } = outcome.failure;
    ctx.ui.notify(
      `verify-gate: ${name} failed (exit ${String(exit)})\n${output}\nLog: ${log}`,
      'warning',
    );
  } else if (outcome.kind !== 'aborted') {
    ctx.ui.notify(`verify-gate: ${env.state.last}`, 'info');
  }
}

async function handleCommand(env: Env, args: string, ctx: ExtensionCommandContext): Promise<void> {
  const { state } = env;
  state.ctx = ctx;
  const sub = args.trim();
  if (sub === 'off' || sub === 'on') {
    state.userOff = sub === 'off';
    updateStatus(state);
    ctx.ui.notify(`verify-gate ${sub} for this session`, 'info');
  } else if (sub === 'run') {
    await runNow(env, ctx);
  } else if (sub === '') {
    ctx.ui.notify(describeState(state, resolveCommands(env, ctx)), 'info');
  } else {
    ctx.ui.notify('usage: /verify-gate [run|on|off]', 'warning');
  }
}

export function registerVerifyGateCommand(env: Env): void {
  env.pi.registerCommand('verify-gate', {
    description: 'Show the verify-gate state; subcommands: run, on, off',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await handleCommand(env, args, ctx);
    },
  });
}
