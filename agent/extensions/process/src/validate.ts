import { isAbsolute, relative, sep } from 'node:path';

/** Pure validation of the `process` tool parameters. No I/O: callers resolve real paths first. */

export const NAME_MAX = 32;
export const DEFAULT_LINES = 50;
export const MAX_LINES = 400;
export const READY_TIMEOUT_MAX_SEC = 600;
export const MAX_PORT = 65_535;

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

function pass<T>(value: T): Checked<T> {
  return { ok: true, value };
}

const NOTHING: Checked<undefined> = { ok: true, value: undefined };
const MS_PER_SECOND = 1000;

function fail<T>(error: string): Checked<T> {
  return { ok: false, error };
}

/** A process name: kebab-case, 1 to 32 characters. */
export function checkName(name?: string): Checked<string> {
  if (name === undefined || name === '') {
    return fail('name is required');
  }
  if (name.length > NAME_MAX || !NAME_PATTERN.test(name)) {
    return fail(
      `name must be kebab-case, 1-${String(NAME_MAX)} characters: ${JSON.stringify(name)}`,
    );
  }
  return pass(name);
}

export function checkCommand(command: string | undefined): Checked<string> {
  return command === undefined || command.trim() === ''
    ? fail('command is required')
    : pass(command);
}

/** The number of log lines to return: default 50, at most 400, at least 1. */
export function checkLines(lines?: number): Checked<number> {
  if (lines === undefined) {
    return pass(DEFAULT_LINES);
  }
  if (!Number.isInteger(lines) || lines < 1) {
    return fail('lines must be a positive integer');
  }
  return pass(Math.min(lines, MAX_LINES));
}

/** Compiles a `filter` or `ready.pattern` source. */
export function checkRegex(source: string | undefined, label: string): Checked<RegExp | undefined> {
  if (source === undefined || source === '') {
    return NOTHING;
  }
  try {
    return pass(new RegExp(source, 'u'));
  } catch (error: unknown) {
    return fail(`${label} is not a valid regex: ${error instanceof Error ? error.message : ''}`);
  }
}

export type ReadyParams = {
  readonly pattern?: string | undefined;
  readonly port?: number | undefined;
  readonly timeoutSec?: number | undefined;
};

export type ReadyCheck = {
  readonly pattern: RegExp | undefined;
  readonly port: number | undefined;
  readonly timeoutMs: number;
};

function checkPort(port: number | undefined): string | undefined {
  return port !== undefined && (!Number.isInteger(port) || port < 1 || port > MAX_PORT)
    ? `ready.port must be an integer from 1 to ${String(MAX_PORT)}`
    : undefined;
}

function checkTimeout(timeoutSec: number | undefined): string | undefined {
  return timeoutSec !== undefined && (!Number.isFinite(timeoutSec) || timeoutSec <= 0)
    ? 'ready.timeoutSec must be a positive number'
    : undefined;
}

/** Validates a ready check. `timeoutSec` defaults to `defaultTimeoutSec` and is capped at 600. */
export function checkReady(
  ready: ReadyParams | undefined,
  defaultTimeoutSec: number,
): Checked<ReadyCheck | undefined> {
  if (ready === undefined) {
    return NOTHING;
  }
  const pattern = checkRegex(ready.pattern, 'ready.pattern');
  if (!pattern.ok) {
    return pattern;
  }
  const problem = checkPort(ready.port) ?? checkTimeout(ready.timeoutSec);
  if (problem !== undefined) {
    return fail(problem);
  }
  if (pattern.value === undefined && ready.port === undefined) {
    return fail('ready needs a pattern or a port');
  }
  const seconds = Math.min(ready.timeoutSec ?? defaultTimeoutSec, READY_TIMEOUT_MAX_SEC);
  return pass({
    pattern: pattern.value,
    port: ready.port,
    timeoutMs: seconds * MS_PER_SECOND,
  });
}

/** True when `target` is `root` or below it. Both must be absolute and already resolved. */
export function isInsideRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** `target` relative to `root` for display; `.` for the root itself. */
export function displayCwd(root: string, target: string): string {
  const rel = relative(root, target);
  return rel === '' ? '.' : rel;
}
