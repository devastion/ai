import { emitMetric } from '@devastion/pi-lib';
import type {
  AgentBeforeSettleEvent,
  BoundaryResult,
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { fingerprint, hasChanges } from './changes.ts';
import type { CommandSpec } from './config.ts';
import { decide } from './decide.ts';
import type { Deps } from './deps.ts';
import { detectCommands } from './detect.ts';
import { buildMessage } from './message.ts';
import type { Failure } from './message.ts';
import { resolveBinary, runChecks } from './run.ts';
import type { RunOutcome } from './run.ts';
import { isActive, MESSAGE_TYPE, updateStatus } from './state.ts';
import type { State } from './state.ts';

/** What the gate and the commands share. */
export type Env = { readonly pi: ExtensionAPI; readonly deps: Deps; readonly state: State };

export type Resolved = {
  readonly commands: readonly CommandSpec[];
  readonly source: 'config' | 'auto-detected' | 'none';
};

export function resolveCommands(env: Env, ctx: ExtensionContext): Resolved {
  const { config } = env.state;
  if (config.commands !== undefined) {
    return { commands: config.commands, source: 'config' };
  }
  // Autodetected commands run project scripts, so only a trusted project may supply them.
  if (!config.autoDetect || !ctx.isProjectTrusted()) {
    return { commands: [], source: 'none' };
  }
  const commands = detectCommands(ctx.cwd, env.deps.fs, { includeTests: config.includeTests });
  return { commands, source: commands.length === 0 ? 'none' : 'auto-detected' };
}

function abortSignal(state: State, ctx: ExtensionContext): AbortSignal {
  // UNVERIFIED: whether `ctx.signal` is set inside `agent_before_settle` (the agent is no longer
  // streaming there). The local controller is the fallback and is aborted on shutdown.
  return ctx.signal === undefined
    ? state.controller.signal
    : AbortSignal.any([ctx.signal, state.controller.signal]);
}

function noteOutcome(state: State, outcome: RunOutcome): void {
  if (outcome.kind === 'pass') {
    state.last = `✓ ${String(outcome.ran)} checks passed`;
  } else if (outcome.kind === 'partial') {
    state.last = `partial: ${String(outcome.ran)} checks passed; skipped: ${outcome.skipped.join(', ')}`;
  } else if (outcome.kind === 'fail') {
    const { name, exit, log } = outcome.failure;
    const skipped = outcome.skipped.length === 0 ? '' : `; skipped: ${outcome.skipped.join(', ')}`;
    state.last = `✗ ${name} failed (exit ${String(exit)}); log: ${log}${skipped}`;
  } else {
    state.last = outcome.kind === 'none' ? 'no checks ran' : 'aborted';
  }
}

function phaseOf(outcome: RunOutcome): 'pass' | 'partial' | 'fail' | undefined {
  return outcome.kind === 'pass' || outcome.kind === 'partial' || outcome.kind === 'fail'
    ? outcome.kind
    : undefined;
}

/** Runs the checks with the status line and the last result kept up to date. */
export async function execute(
  env: Env,
  ctx: ExtensionContext,
  commands: readonly CommandSpec[],
): Promise<RunOutcome> {
  const { pi, deps, state } = env;
  state.phase = 'running';
  updateStatus(state);
  let outcome: RunOutcome = { kind: 'aborted' };
  try {
    outcome = await runChecks({
      exec: async (command, args, options) => {
        const reply = await pi.exec(command, args, options);
        return reply;
      },
      commands,
      cwd: ctx.cwd,
      signal: abortSignal(state, ctx),
      timeoutSec: state.config.timeoutSec,
      outputLines: state.config.outputLines,
      resolveBin: (bin) =>
        resolveBinary(bin, ctx.cwd, deps.env, (path) => deps.fs.isExecutable(path)),
      skipped: state.skipped,
      notify: (message) => {
        ctx.ui.notify(message, 'info');
      },
      writeLog: deps.writeLog,
    });
  } finally {
    state.phase = phaseOf(outcome);
    updateStatus(state);
  }
  noteOutcome(state, outcome);
  return outcome;
}

async function snapshot(env: Env, ctx: ExtensionContext): Promise<string | undefined> {
  const result = await fingerprint(
    async (command, args, options) => {
      const reply = await env.pi.exec(command, args, options);
      return reply;
    },
    ctx.cwd,
    env.deps.stat,
  );
  return result;
}

/** Records the fingerprint at `agent_start` and clears the edit flag. */
export async function beginRun(env: Env, ctx: ExtensionContext): Promise<void> {
  const { state } = env;
  state.ctx = ctx;
  state.edited = false;
  state.bashRan = false;
  state.baseline = isActive(state) ? await snapshot(env, ctx) : undefined;
}

async function detectChange(env: Env, ctx: ExtensionContext): Promise<boolean> {
  const { state } = env;
  const after = state.edited ? undefined : await snapshot(env, ctx);
  if (
    !state.edited &&
    state.bashRan &&
    !state.snapshotNoticed &&
    (state.baseline === undefined || after === undefined)
  ) {
    state.snapshotNoticed = true;
    ctx.ui.notify(
      'verify-gate: Git snapshot unavailable; bash changes cannot be detected',
      'warning',
    );
  }
  return hasChanges(state.edited, state.baseline, after);
}

async function continueWith(
  env: Env,
  ctx: ExtensionContext,
  event: AgentBeforeSettleEvent,
  failure: Failure,
): Promise<BoundaryResult> {
  const { state } = env;
  state.round += 1;
  state.edited = false;
  state.bashRan = false;
  state.baseline = await snapshot(env, ctx);
  const content = buildMessage({ round: state.round, maxRounds: state.config.maxRounds, failure });
  return {
    continue: true,
    entries: [
      ...event.entries,
      { type: 'custom_message', customType: MESSAGE_TYPE, content, display: true },
    ],
  };
}

function noticeNoChecks(state: State, ctx: ExtensionContext, due: boolean): void {
  if (due && !state.noChecksNoticed) {
    state.noChecksNoticed = true;
    ctx.ui.notify('verify-gate: no checks found; configure commands in verify-gate.json', 'info');
  }
}

/*
 * Resolved design choices (the plan's VERIFY items):
 * - Continuation: `agent_before_settle` returns `{ continue: true, entries: [...event.entries,
 *   custom_message] }`. `pi.sendMessage({ deliverAs: 'followUp' })` would also work, but how
 *   pi consumes follow-ups at that point is undocumented, so it is not used.
 * - `round` resets in `before_agent_start`, which fires only for user-initiated runs; gate
 *   continuations do not fire it.
 * - Change detection: a successful `edit`/`write`, or a different git fingerprint than at
 *   `agent_start` (catches `bash` edits). Both are re-baselined after a continuation.
 * - The give-up message is a display-only `ctx.ui.notify`, never a `custom_message`, so the model
 *   does not see it.
 */
// oxlint-disable-next-line eslint/complexity -- the gate handles distinct runtime outcomes and decisions
export async function gate(
  env: Env,
  event: AgentBeforeSettleEvent,
  ctx: ExtensionContext,
): Promise<BoundaryResult | undefined> {
  const { state } = env;
  state.ctx = ctx;
  const { commands } = resolveCommands(env, ctx);
  const input = {
    enabled: isActive(state),
    aborted: event.outcome === 'aborted',
    changed: isActive(state) && event.outcome !== 'aborted' && (await detectChange(env, ctx)),
    checks: commands.length,
    round: state.round,
    maxRounds: state.config.maxRounds,
  } as const;
  noticeNoChecks(state, ctx, input.changed && !input.aborted && commands.length === 0);
  if (decide({ ...input, outcome: undefined }) !== 'run') {
    if (
      input.enabled &&
      !input.aborted &&
      !input.changed &&
      state.round > 0 &&
      state.phase === 'fail'
    ) {
      ctx.ui.notify(`verify-gate: checks remain unresolved; ${state.last}`, 'warning');
    }
    return undefined;
  }
  const outcome = await execute(env, ctx, commands);
  if (outcome.kind === 'none' || outcome.kind === 'aborted' || outcome.kind === 'partial') {
    return undefined;
  }
  emitMetric(env.pi.events, 'verify-gate', 'result', {
    passed: outcome.kind === 'pass',
    round: state.round,
    check: outcome.kind === 'fail' ? outcome.failure.name : 'all',
  });
  const decision = decide({ ...input, outcome: outcome.kind });
  if (outcome.kind === 'pass') {
    return undefined;
  }
  if (decision === 'continue') {
    const result = await continueWith(env, ctx, event, outcome.failure);
    return result;
  }
  ctx.ui.notify(
    `verify-gate: checks still failing after ${String(state.round)} rounds (${outcome.failure.name}). Last output: ${outcome.failure.log}`,
    'warning',
  );
  return undefined;
}
