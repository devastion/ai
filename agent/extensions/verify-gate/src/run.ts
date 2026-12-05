import { isAbsolute, join } from 'node:path';

import { findOnPath } from '@devastion/pi-lib';

import type { ExecFn } from './changes.ts';
import type { CommandSpec } from './config.ts';
import { filterOutput, mergeOutput } from './filter.ts';
import type { Failure } from './message.ts';

export type RunOutcome =
  | { readonly kind: 'pass'; readonly ran: number }
  | { readonly kind: 'partial'; readonly ran: number; readonly skipped: readonly string[] }
  | { readonly kind: 'fail'; readonly failure: Failure; readonly skipped: readonly string[] }
  /** Aborted by the user: no result, no message. */
  | { readonly kind: 'aborted' }
  | { readonly kind: 'none' };

export type RunInput = {
  readonly exec: ExecFn;
  readonly commands: readonly CommandSpec[];
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly timeoutSec: number;
  readonly outputLines: number;
  readonly resolveBin: (bin: string) => string | undefined;
  /** Missing command/binary pairs already reported this session. */
  readonly skipped: Set<string>;
  readonly notify: (message: string) => void;
  readonly writeLog: (content: string) => Promise<string>;
};

const MS_PER_SECOND = 1000;

/** Finds the binary without spawning: `pi.exec` reports a missing binary as exit code 1. */
export function resolveBinary(
  bin: string,
  cwd: string,
  env: { readonly PATH?: string | undefined },
  isExecutable: (path: string) => boolean,
): string | undefined {
  if (bin.includes('/')) {
    const path = isAbsolute(bin) ? bin : join(cwd, bin);
    return isExecutable(path) ? path : undefined;
  }
  return findOnPath(bin, env.PATH, isExecutable);
}

async function failure(
  input: RunInput,
  spec: CommandSpec,
  exit: Failure['exit'],
  output: string,
): Promise<Failure> {
  let log: string;
  try {
    log = await input.writeLog(output);
  } catch (error) {
    log = `unavailable (log write failed: ${String(error)})`;
  }
  return {
    name: spec.name,
    command: spec.cmd.join(' '),
    exit,
    log,
    output: filterOutput({ output, outputLines: input.outputLines }),
  };
}

async function runOne(
  input: RunInput,
  spec: CommandSpec,
  bin: string,
): Promise<Failure | 'pass' | 'aborted'> {
  const timeoutSec = spec.timeoutSec ?? input.timeoutSec;
  let result: Awaited<ReturnType<ExecFn>>;
  try {
    result = await input.exec(bin, spec.cmd.slice(1), {
      cwd: input.cwd,
      timeout: timeoutSec * MS_PER_SECOND,
      signal: input.signal,
    });
  } catch (error) {
    if (input.signal.aborted) {
      return 'aborted';
    }
    return failure(input, spec, 'error', `Could not execute check: ${String(error)}`);
  }
  if (input.signal.aborted) {
    return 'aborted';
  }
  if (!result.killed && result.code === 0) {
    return 'pass';
  }
  return failure(
    input,
    spec,
    result.killed ? 'timeout' : result.code,
    mergeOutput(result.stdout, result.stderr),
  );
}

type Step = Failure | 'pass' | 'aborted' | 'skipped';

async function step(input: RunInput, spec: CommandSpec): Promise<Step> {
  const [bin = ''] = spec.cmd;
  const key = JSON.stringify([spec.name, bin]);
  const resolved = input.resolveBin(bin);
  if (resolved === undefined) {
    if (!input.skipped.has(key)) {
      input.skipped.add(key);
      input.notify(`verify-gate: ${bin} not found; skipping ${spec.name}`);
    }
    return 'skipped';
  }
  const outcome = await runOne(input, spec, resolved);
  return outcome;
}

/** Runs the checks one after another and stops at the first failure. */
export async function runChecks(input: RunInput): Promise<RunOutcome> {
  let ran = 0;
  const skipped: string[] = [];
  for (const spec of input.commands) {
    if (input.signal.aborted) {
      return { kind: 'aborted' };
    }
    const outcome = await step(input, spec);
    if (outcome === 'aborted') {
      return { kind: 'aborted' };
    }
    if (outcome !== 'pass' && outcome !== 'skipped') {
      return { kind: 'fail', failure: outcome, skipped };
    }
    if (outcome === 'skipped') {
      skipped.push(spec.name);
    } else {
      ran += 1;
    }
  }
  if (skipped.length > 0) {
    return { kind: 'partial', ran, skipped };
  }
  return ran === 0 ? { kind: 'none' } : { kind: 'pass', ran };
}
