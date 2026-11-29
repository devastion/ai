import { join } from 'node:path';

import type { ExecResult, ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { reportKind, runnerArgs } from './command.ts';
import type { Deps } from './deps.ts';
import { invocation, overrideInvocation, resolveLauncher } from './launcher.ts';
import type { BinaryEnv, Invocation } from './launcher.ts';
import { parseJsonReport } from './parse-json.ts';
import { parseJunitReport } from './parse-junit.ts';
import type { RunPlan } from './plan.ts';
import { nextRunNumber } from './state.ts';
import type { State } from './state.ts';
import type { Parsed } from './types.ts';

export type RunEnv = { readonly pi: ExtensionAPI; readonly deps: Deps; readonly state: State };

export type Outcome =
  | {
      readonly kind: 'report';
      readonly plan: RunPlan;
      readonly parsed: Parsed;
      readonly durationMs: number;
      readonly reportPath: string;
      /** Set when the runner exited non-zero although no test failed: not a clean pass. */
      readonly strayExit?: { readonly code: number | null; readonly output: string };
    }
  | {
      readonly kind: 'no-report';
      readonly plan: RunPlan;
      readonly reason: string;
      readonly output: string;
    }
  | { readonly kind: 'aborted' };

export type RunContext = {
  readonly sessionId: string;
  readonly signal: AbortSignal | undefined;
  /** One deadline for the whole call, shared by every run. */
  readonly deadline: number;
  readonly timeoutSec: number;
};

export const REPORT_DIR = 'pi-test-run';
/** Combined stdout and stderr cap per run: 64 MiB. */
const MAX_BUFFER = 67_108_864;

function joinOutput(exec: ExecResult): string {
  return [exec.stdout, exec.stderr].filter((part) => part !== '').join('\n');
}

export function binaryEnv(deps: Deps): BinaryEnv {
  return {
    isExecutable: (path) => deps.fs.isExecutable(path),
    path: deps.env.PATH,
    isRepoRoot: (dir) => deps.fs.exists(join(dir, '.git')),
  };
}

type Prepared =
  | { readonly kind: 'ok'; readonly invocation: Invocation }
  | { readonly kind: 'missing'; readonly what: string };

function prepare(deps: Deps, plan: RunPlan, report: string): Prepared {
  const binaries = binaryEnv(deps);
  if (plan.override !== undefined) {
    return overrideInvocation(
      { override: plan.override, cwd: plan.root, report, selection: plan.selection },
      binaries,
    );
  }
  if (plan.detected === undefined) {
    throw new Error('test-run: a plan needs a detected runner or an override');
  }
  const launcher = resolveLauncher(plan.detected, binaries);
  if (launcher.kind === 'missing') {
    return launcher;
  }
  const args = runnerArgs({
    ...plan.selection,
    runner: plan.runner,
    report,
    nodeGlobs: plan.detected.nodeGlobs,
  });
  return { kind: 'ok', invocation: invocation(launcher.launcher, args, {}) };
}

function noReport(plan: RunPlan, reason: string, output = ''): Outcome {
  return { kind: 'no-report', plan, reason, output };
}

function parseReport(text: string, plan: RunPlan): Parsed | undefined {
  return reportKind(plan.runner) === 'json'
    ? parseJsonReport(text, plan.root)
    : parseJunitReport(text, plan.root, plan.runner);
}

type Spawned =
  | { readonly kind: 'done'; readonly exec: ExecResult; readonly durationMs: number }
  | { readonly kind: 'stopped'; readonly outcome: Outcome };

async function spawn(
  env: RunEnv,
  plan: RunPlan,
  command: Invocation,
  run: RunContext,
): Promise<Spawned> {
  const { deps } = env;
  const remaining = run.deadline - deps.now();
  if (remaining <= 0) {
    return {
      kind: 'stopped',
      outcome: noReport(plan, `timed out after ${String(run.timeoutSec)}s`),
    };
  }
  const started = deps.now();
  const exec = await env.pi.exec(command.command, command.args, {
    cwd: plan.root,
    timeout: remaining,
    maxBuffer: MAX_BUFFER,
    ...(run.signal === undefined ? {} : { signal: run.signal }),
  });
  // A killed process is either the user's abort or our timeout; only the signal tells them apart.
  if (run.signal?.aborted === true) {
    return { kind: 'stopped', outcome: { kind: 'aborted' } };
  }
  if (exec.killed) {
    const reason = exec.truncated
      ? 'output limit exceeded'
      : `timed out after ${String(run.timeoutSec)}s`;
    return { kind: 'stopped', outcome: noReport(plan, reason, joinOutput(exec)) };
  }
  return { kind: 'done', exec, durationMs: deps.now() - started };
}

/**
 * Runs one plan and reads its report. A report counts only when it exists, parses completely and
 * is newer than this run: the file is deleted first.
 */
export async function runOne(env: RunEnv, plan: RunPlan, run: RunContext): Promise<Outcome> {
  const { deps, state } = env;
  const extension = reportKind(plan.runner) === 'json' ? 'json' : 'xml';
  const name = `${String(nextRunNumber(state))}-${deps.randomId()}.${extension}`;
  const reportPath = join(deps.tmpDir, REPORT_DIR, run.sessionId, name);
  const prepared = prepare(deps, plan, reportPath);
  if (prepared.kind === 'missing') {
    return noReport(plan, `${prepared.what} not found`);
  }
  await deps.prepareReport(reportPath);
  const spawned = await spawn(env, plan, prepared.invocation, run);
  if (spawned.kind === 'stopped') {
    return spawned.outcome;
  }
  const { exec, durationMs } = spawned;
  const text = await deps.readReport(reportPath);
  const parsed = text === undefined ? undefined : parseReport(text, plan);
  if (parsed === undefined) {
    return noReport(
      plan,
      `exit ${String(exec.code)}, report missing or unreadable`,
      joinOutput(exec),
    );
  }
  if (parsed.failed + parsed.passed + parsed.skipped === 0 && exec.code !== 0) {
    return noReport(plan, `no tests ran, exit ${String(exec.code)}`, joinOutput(exec));
  }
  if (parsed.failed === 0 && exec.code !== 0) {
    const strayExit = { code: exec.code, output: joinOutput(exec) };
    return { kind: 'report', plan, parsed, durationMs, reportPath, strayExit };
  }
  return { kind: 'report', plan, parsed, durationMs, reportPath };
}
