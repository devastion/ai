import { describeError } from '@devastion/pi-lib';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import type { Diagnostic, ParserId } from './diagnostic.ts';
import { PARSERS } from './parsers/index.ts';

export type RunOutcome =
  | { readonly kind: 'ok'; readonly diagnostics: readonly Diagnostic[] }
  | { readonly kind: 'timeout'; readonly timeoutMs: number }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'aborted' };

export type RunRequest = {
  readonly checker: string;
  readonly binPath: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly parser: ParserId;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
};

/** 16 MiB. */
const MAX_BUFFER = 16_777_216;
const REASON_MAX = 200;

type ExecResult = Awaited<ReturnType<ExtensionAPI['exec']>>;
type Executed = { readonly error: string } | { readonly result: ExecResult };

function firstLine(text: string, max: number): string {
  const line = text.split(/\r?\n/u).find((l) => l.trim() !== '') ?? '';
  return line.trim().slice(0, max);
}

async function tryExec(pi: Pick<ExtensionAPI, 'exec'>, request: RunRequest): Promise<Executed> {
  try {
    const result = await pi.exec(request.binPath, [...request.args], {
      cwd: request.cwd,
      signal: request.signal,
      timeout: request.timeoutMs,
      maxBuffer: MAX_BUFFER,
    });
    return { result };
  } catch (error: unknown) {
    return { error: firstLine(describeError(error), REASON_MAX) };
  }
}

function outcomeOf(result: ExecResult, request: RunRequest): RunOutcome {
  if (result.killed) {
    return result.truncated
      ? { kind: 'failed', reason: 'output exceeded the buffer limit' }
      : { kind: 'timeout', timeoutMs: request.timeoutMs };
  }
  const parsed = PARSERS[request.parser](result.stdout, request.checker);
  const crashed = result.code !== 0 && (parsed === undefined || parsed.length === 0);
  if (parsed === undefined || crashed) {
    const reason =
      firstLine(result.stderr, REASON_MAX) ||
      firstLine(result.stdout, REASON_MAX) ||
      `exit code ${result.code}`;
    return { kind: 'failed', reason };
  }
  return { kind: 'ok', diagnostics: parsed };
}

/**
 * Runs one checker without a shell. A non-zero exit with parseable output is normal. The run
 * counts as failed only when the output does not parse, or nothing parsed and the exit was non-zero.
 */
export async function runChecker(
  pi: Pick<ExtensionAPI, 'exec'>,
  request: RunRequest,
): Promise<RunOutcome> {
  const executed = await tryExec(pi, request);
  if ('error' in executed) {
    return { kind: 'failed', reason: executed.error };
  }
  return request.signal.aborted ? { kind: 'aborted' } : outcomeOf(executed.result, request);
}
