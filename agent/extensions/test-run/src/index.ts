/* oxlint-disable new-cap -- TypeBox builders are capitalised functions */
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

import { combine, emptyDetails, publish, result } from './combine.ts';
import type { ToolResult } from './combine.ts';
import { registerTestRunCommand, startSession } from './commands.ts';
import { MAX_TIMEOUT_SEC } from './config.ts';
import { realDeps } from './deps.ts';
import type { Deps } from './deps.ts';
import { loadOverride, planRuns } from './plan.ts';
import type { Params } from './plan.ts';
import { runOne } from './run.ts';
import type { Outcome, RunContext, RunEnv } from './run.ts';
import { createState, setLast, setLastFailures } from './state.ts';

export { realDeps } from './deps.ts';
export type { Deps } from './deps.ts';

export const TOOL_NAME = 'test_run';

const MS_PER_SECOND = 1000;

const DESCRIPTION =
  "Run the project's tests and get a summary plus each failure with its location. Prefer this over running test commands through bash. Use targets or name to run a subset, and failed: true to re-run only what failed last time.";

const TARGETS = Type.Array(Type.String(), {
  description:
    'Test files or directories to run. Targets in different projects run as separate runs.',
});
const NAME = Type.String({
  description:
    'Run only tests whose name matches (a regular expression; for pytest a -k expression).',
});
const FAILED = Type.Boolean({
  description:
    'Re-run only what failed in the previous call. Takes precedence over targets and name.',
});
const TIMEOUT = Type.Number({
  default: 600,
  minimum: 1,
  maximum: MAX_TIMEOUT_SEC,
  description:
    'One deadline for the whole call, shared by all runs, in seconds. Default 600, at most 1800.',
});

const PARAMETERS = Type.Object({
  targets: Type.Optional(TARGETS),
  name: Type.Optional(NAME),
  failed: Type.Optional(FAILED),
  timeoutSec: Type.Optional(TIMEOUT),
});

function remember(env: RunEnv, outcome: ToolResult): ToolResult {
  setLast(env.state, {
    text: outcome.content.map((part) => part.text).join('\n'),
    isError: outcome.isError,
    details: outcome.details,
  });
  return outcome;
}

function clampTimeout(requested: number | undefined, fallback: number): number {
  const value = typeof requested === 'number' && Number.isFinite(requested) ? requested : fallback;
  return Math.min(Math.max(value, 1), MAX_TIMEOUT_SEC);
}

async function runAll(
  env: RunEnv,
  plans: Array<Parameters<typeof runOne>[1]>,
  run: RunContext,
): Promise<Array<Exclude<Outcome, { kind: 'aborted' }>> | undefined> {
  const outcomes: Array<Exclude<Outcome, { kind: 'aborted' }>> = [];
  for (const plan of plans) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- runs share one deadline and go one after another
    const outcome = await runOne(env, plan, run);
    if (outcome.kind === 'aborted') {
      return undefined;
    }
    outcomes.push(outcome);
  }
  return outcomes;
}

async function execute(
  env: RunEnv,
  params: Params,
  signal: AbortSignal | undefined,
  ctx: ExtensionContext,
): Promise<ToolResult> {
  const loaded = loadOverride(env.deps, ctx);
  if (loaded.kind === 'invalid') {
    return result(loaded.error, emptyDetails('none', []), true);
  }
  const override = loaded.kind === 'ok' ? loaded.override : undefined;
  const planned = planRuns({
    deps: env.deps,
    lastFailures: env.state.lastFailures,
    ctx,
    params,
    override,
  });
  if (planned.kind === 'rejected') {
    return result(planned.error, emptyDetails('none', []), true);
  }
  if (planned.kind === 'nothing') {
    return remember(env, result('nothing to re-run', emptyDetails('none', []), false));
  }
  if (planned.plans.length === 0) {
    return remember(env, result(planned.unsupported.join('\n'), emptyDetails('none', []), false));
  }
  const timeoutSec = clampTimeout(params.timeoutSec, env.state.config.defaultTimeoutSec);
  const outcomes = await runAll(env, planned.plans, {
    sessionId: ctx.sessionManager.getSessionId(),
    signal,
    deadline: env.deps.now() + timeoutSec * MS_PER_SECOND,
    timeoutSec,
  });
  if (outcomes === undefined) {
    return result('test run aborted', emptyDetails('none', []), true);
  }
  const combined = combine({
    cwd: ctx.cwd,
    config: env.state.config,
    outcomes,
    unsupported: planned.unsupported,
    previous: env.state.lastFailures,
  });
  setLastFailures(env.state, combined.lastFailures);
  if (combined.published !== undefined) {
    const { runner, summary, failures } = combined.published;
    publish(env.pi, runner, summary, failures);
  }
  return remember(env, combined.result);
}

/** Runs the project's tests through the `test_run` tool and returns a summary plus each failure. */
export function createTestRun(pi: ExtensionAPI, deps: Deps): void {
  const env: RunEnv = { pi, deps, state: createState() };

  pi.registerTool({
    name: TOOL_NAME,
    label: 'Test Run',
    description: DESCRIPTION,
    promptSnippet: 'test_run: run the project tests and get failures with locations',
    promptGuidelines: [
      'Use test_run instead of running test commands through bash: it returns only the summary and the failures.',
    ],
    parameters: PARAMETERS,
    // oxlint-disable-next-line eslint/max-params -- pi's `execute` signature
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const outcome = await execute(env, params, signal, ctx);
      return outcome;
    },
  });

  pi.on('session_start', async (_event, ctx) => {
    await startSession(env, ctx);
  });

  registerTestRunCommand(pi, env);
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function testRun(pi: ExtensionAPI): void {
  createTestRun(pi, realDeps());
}
