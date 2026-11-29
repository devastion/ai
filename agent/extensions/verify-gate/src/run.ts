import { delimiter, isAbsolute, join } from 'node:path';

import type { ExecFn } from './changes.ts';
import type { CommandSpec } from './config.ts';
import { filterOutput, mergeOutput } from './filter.ts';
import type { Failure } from './message.ts';

export type RunOutcome =
  | { readonly kind: 'pass'; readonly ran: number }
  | { readonly kind: 'fail'; readonly failure: Failure }
  /** Aborted by the user: no result, no message. */
  | { readonly kind: 'aborted' }
  /** Every check was skipped. */
  | { readonly kind: 'none' };

export type RunInput = {
  readonly exec: ExecFn;
  readonly commands: readonly CommandSpec[];
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly timeoutSec: number;
  readonly outputLines: number;
  readonly resolveBin: (bin: string) => string | undefined;
  /** Check names whose binary is missing; updated here, kept by the caller for the session. */
  readonly skipped: Set<string>;
  readonly notify: (message: string) => void;
  readonly logPath: (name: string) => string;
  readonly writeLog: (path: string, content: string) => Promise<void>;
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
  return (env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => dir !== '')
    .map((dir) => join(dir, bin))
    .find((path) => isExecutable(path));
}

async function runOne(
  input: RunInput,
  spec: CommandSpec,
  bin: string,
): Promise<Failure | 'pass' | 'aborted'> {
  const timeoutSec = spec.timeoutSec ?? input.timeoutSec;
  const result = await input.exec(bin, spec.cmd.slice(1), {
    cwd: input.cwd,
    timeout: timeoutSec * MS_PER_SECOND,
    signal: input.signal,
  });
  // A killed process is either the user's abort or our timeout; only the signal tells them apart.
  if (input.signal.aborted) {
    return 'aborted';
  }
  const timedOut = result.killed;
  if (!timedOut && result.code === 0) {
    return 'pass';
  }
  const output = mergeOutput(result.stdout, result.stderr);
  const log = input.logPath(spec.name);
  await input.writeLog(log, output);
  return {
    name: spec.name,
    command: spec.cmd.join(' '),
    exit: timedOut ? 'timeout' : result.code,
    log,
    output: filterOutput({ output, outputLines: input.outputLines }),
  };
}

type Step = Failure | 'pass' | 'aborted' | 'skipped';

async function step(input: RunInput, spec: CommandSpec): Promise<Step> {
  const [bin = ''] = spec.cmd;
  const resolved = input.skipped.has(spec.name) ? undefined : input.resolveBin(bin);
  if (resolved === undefined) {
    if (!input.skipped.has(spec.name)) {
      input.skipped.add(spec.name);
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
  for (const spec of input.commands) {
    if (input.signal.aborted) {
      return { kind: 'aborted' };
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- checks run in order and stop at the first failure
    const outcome = await step(input, spec);
    if (outcome === 'aborted') {
      return { kind: 'aborted' };
    }
    if (outcome !== 'pass' && outcome !== 'skipped') {
      return { kind: 'fail', failure: outcome };
    }
    ran += outcome === 'pass' ? 1 : 0;
  }
  return ran === 0 ? { kind: 'none' } : { kind: 'pass', ran };
}
