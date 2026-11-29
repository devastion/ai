import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { Config } from './config.ts';
import type { Job } from './job.ts';
import { checkCommand, checkName, checkReady, isInsideRoot } from './validate.ts';
import type { ReadyCheck, ReadyParams } from './validate.ts';

export type StartParams = {
  readonly name?: string | undefined;
  readonly command?: string | undefined;
  readonly cwd?: string | undefined;
  readonly ready?: ReadyParams | undefined;
  /** The project root: `ctx.cwd`. */
  readonly root: string;
};

/** A validated start: everything needed to spawn. */
export type Prepared = Checked & {
  /** Real path, inside the project. */
  readonly cwd: string;
  readonly realRoot: string;
};

type Resolved = { ok: true; cwd: string; realRoot: string } | { ok: false; error: string };

/** The real path of `cwd` (default: the project), which must lie inside the real project root. */
export async function resolveCwd(root: string, cwd: string | undefined): Promise<Resolved> {
  const wanted = resolve(root, cwd ?? '.');
  try {
    const [real, realRoot] = await Promise.all([realpath(wanted), realpath(root)]);
    return isInsideRoot(realRoot, real)
      ? { ok: true, cwd: real, realRoot }
      : { ok: false, error: `cwd ${wanted} is outside the project (${realRoot})` };
  } catch {
    return { ok: false, error: `cwd ${wanted} does not exist` };
  }
}

/** The parameters of a start once checked, before the cwd is resolved. */
export type Checked = {
  readonly name: string;
  readonly command: string;
  readonly raw: ReadyParams | undefined;
  readonly ready: ReadyCheck | undefined;
};

/** Synchronous checks of a start. Returns the problem as a string. */
export function checkStart(params: StartParams, config: Config): Checked | string {
  const name = checkName(params.name);
  const command = checkCommand(params.command);
  const ready = checkReady(params.ready, config.defaultReadyTimeoutSec);
  if (!name.ok) {
    return name.error;
  }
  if (!command.ok) {
    return command.error;
  }
  return ready.ok
    ? { name: name.value, command: command.value, raw: params.ready, ready: ready.value }
    : ready.error;
}

export function limitText(max: number): string {
  return `${String(max)} processes are already running (maxProcesses). Stop one first.`;
}

export type Claim = {
  readonly name: string;
  readonly existing: Job | undefined;
  readonly reserved: ReadonlySet<string>;
  readonly running: number;
  readonly max: number;
};

/** Why `name` cannot be started now, or `undefined`. Running and reserved names both count. */
export function claimProblem(claim: Claim): string | undefined {
  const { name, existing } = claim;
  if (existing?.state === 'running' || claim.reserved.has(name)) {
    const pid = existing?.pid === undefined ? '' : ` (pid ${String(existing.pid)})`;
    return `${name} is already running${pid}. Use restart or another name.`;
  }
  return claim.running + claim.reserved.size >= claim.max ? limitText(claim.max) : undefined;
}
