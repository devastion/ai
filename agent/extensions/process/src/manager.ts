import type { ProcessStatusV1 } from '@devastion/pi-lib';

import type { Config } from './config.ts';
import { Job } from './job.ts';
import { findJob, listJobs, readLogs, sendLine, statusEntry } from './logs.ts';
import type { LogsParams } from './logs.ts';
import {
  MS_PER_SECOND,
  RESULT_TAIL_NOTICE,
  RESULT_TAIL_STOP,
  exitLabel,
  fail,
  withLines,
} from './outcomes.ts';
import type { Outcome } from './outcomes.ts';
import { checkStart, claimProblem, limitText, resolveCwd } from './prepare.ts';
import type { Checked, Prepared, StartParams } from './prepare.ts';
import type { ManagerDeps, ManagerHooks } from './types.ts';
import { awaitStart, childEnv, exitedWithin } from './wait.ts';

export type { Outcome } from './outcomes.ts';
export type { LogsParams } from './logs.ts';
export type { StartParams } from './prepare.ts';
export type { ExitInfo, ManagerDeps, ManagerHooks } from './types.ts';

const SHUT_DOWN = 'the process manager is shut down';

/** Runs background processes. Holds every process started this session, running or exited. */
export class ProcessManager {
  public config: Config;
  readonly #deps: ManagerDeps;
  readonly #hooks: ManagerHooks;
  readonly #jobs = new Map<string, Job>();
  /** Names being started or restarted: they hold their name and a slot before any await. */
  readonly #reserved = new Set<string>();
  #disposed = false;
  #realRoot: string | undefined = undefined;

  public constructor(config: Config, deps: ManagerDeps, hooks: ManagerHooks) {
    this.config = config;
    this.#deps = deps;
    this.#hooks = hooks;
  }

  public running(): Job[] {
    return [...this.#jobs.values()].filter((job) => job.state === 'running');
  }

  public get(name: string): Job | undefined {
    return this.#jobs.get(name);
  }

  public status(): ProcessStatusV1 {
    return { running: this.running().map((job) => statusEntry(job)) };
  }

  public async start(params: StartParams, signal?: AbortSignal): Promise<Outcome> {
    const checked = checkStart(params, this.config);
    if (typeof checked === 'string') {
      return fail(checked);
    }
    // Everything up to here is synchronous: two parallel starts cannot both pass this point.
    const refusal = this.#claim(checked.name);
    if (refusal !== undefined) {
      return fail(refusal);
    }
    try {
      return await this.#run(checked, params, signal);
    } finally {
      this.#reserved.delete(checked.name);
    }
  }

  public logs(params: LogsParams, moveCursor = true): Outcome {
    const job = this.#find(params.name);
    return typeof job === 'string' ? fail(job) : readLogs(job, params, moveCursor);
  }

  public async send(params: {
    name?: string | undefined;
    input?: string | undefined;
  }): Promise<Outcome> {
    const job = this.#find(params.name);
    if (typeof job === 'string') {
      return fail(job);
    }
    const outcome = await sendLine(job, params.input);
    return outcome;
  }

  public async stop(name: string | undefined): Promise<Outcome> {
    const job = this.#find(name);
    if (typeof job === 'string') {
      return fail(job);
    }
    await this.#stopJob(job, this.config.stopGraceSec * MS_PER_SECOND);
    job.markSeen();
    return withLines(
      `${job.name} stopped (exit ${exitLabel(job)})`,
      job.buffer.tail(RESULT_TAIL_STOP),
    );
  }

  /**
   * Stops `name` and starts it again. With a `command`, `cwd` comes from the call (default the
   * project root), exactly as for `start`; without one, the stored command and cwd are reused.
   */
  public async restart(params: StartParams, signal?: AbortSignal): Promise<Outcome> {
    const job = this.#find(params.name);
    if (typeof job === 'string') {
      return fail(job);
    }
    if (this.#disposed) {
      return fail(SHUT_DOWN);
    }
    if (this.#reserved.has(job.name)) {
      return fail(`${job.name} is already being started`);
    }
    this.#reserved.add(job.name);
    try {
      return await this.#restartHeld(job, params, signal);
    } finally {
      this.#reserved.delete(job.name);
    }
  }

  /** One line per process, running or exited. */
  public list(root: string): string {
    return listJobs([...this.#jobs.values()], this.#realRoot ?? root, this.#deps.now());
  }

  /** Refuses every later start, then stops everything. For `session_shutdown`. */
  public async dispose(graceMs: number): Promise<void> {
    this.#disposed = true;
    await this.stopAll(graceMs);
  }

  /** SIGTERM to every running group, SIGKILL after `graceMs`; groups of exited jobs get SIGKILL. */
  public async stopAll(graceMs: number): Promise<void> {
    await Promise.all(
      [...this.#jobs.values()].map(async (job) => {
        await this.#stopJob(job, graceMs);
      }),
    );
  }

  /** The only thing a Node `exit` handler can do: SIGKILL each group, synchronously. */
  public killAll(): void {
    this.#disposed = true;
    for (const job of this.#jobs.values()) {
      this.#kill(job, 'SIGKILL');
    }
  }

  #find(name: string | undefined): Job | string {
    return findJob(this.#jobs, name);
  }

  /** Synchronous: the problem, or `undefined` once `name` and a slot are reserved. */
  #claim(name: string): string | undefined {
    const problem = this.#disposed
      ? SHUT_DOWN
      : claimProblem({
          name,
          existing: this.#jobs.get(name),
          reserved: this.#reserved,
          running: this.running().length,
          max: this.config.maxProcesses,
        });
    if (problem === undefined) {
      this.#reserved.add(name);
    }
    return problem;
  }

  async #restartHeld(job: Job, params: StartParams, signal?: AbortSignal): Promise<Outcome> {
    await this.#stopJob(job, this.config.stopGraceSec * MS_PER_SECOND);
    const withCommand = params.command !== undefined;
    const checked = checkStart(
      {
        name: job.name,
        command: params.command ?? job.command,
        ready: params.ready ?? job.ready,
        root: params.root,
      },
      this.config,
    );
    if (typeof checked === 'string') {
      return fail(checked);
    }
    // This restart's own reservation is one of the counted slots.
    if (this.running().length + this.#reserved.size > this.config.maxProcesses) {
      return fail(limitText(this.config.maxProcesses));
    }
    const outcome = await this.#run(
      checked,
      { ...params, cwd: withCommand ? params.cwd : job.cwd },
      signal,
    );
    return outcome;
  }

  async #run(checked: Checked, params: StartParams, signal?: AbortSignal): Promise<Outcome> {
    const cwd = await resolveCwd(params.root, params.cwd);
    if (!cwd.ok) {
      return fail(cwd.error);
    }
    if (this.#disposed) {
      return fail(SHUT_DOWN);
    }
    this.#realRoot = cwd.realRoot;
    const job = await this.#launch({ ...checked, cwd: cwd.cwd, realRoot: cwd.realRoot });
    if (this.#isDisposed()) {
      // The session ended while the log directory was being made.
      job.markStopping();
      this.#kill(job, 'SIGKILL');
      await job.exited;
      return fail(SHUT_DOWN);
    }
    const outcome = await awaitStart(
      job,
      { ready: checked.ready, signal },
      {
        connect: this.#deps.connect,
        now: this.#deps.now,
        stop: async () => {
          await this.#stopJob(job, this.config.stopGraceSec * MS_PER_SECOND);
        },
      },
    );
    return outcome;
  }

  async #launch(prepared: Prepared): Promise<Job> {
    const job = await Job.create(
      { name: prepared.name, command: prepared.command, cwd: prepared.cwd, ready: prepared.raw },
      {
        spawn: this.#deps.spawn,
        env: childEnv(this.#deps.env, this.config.env),
        logDir: this.#deps.logDir,
        bufferLines: this.config.bufferLines,
        startedAt: this.#deps.now(),
        now: this.#deps.now,
        onExit: (exited) => {
          this.#exited(exited);
        },
      },
    );
    this.#jobs.set(job.name, job);
    this.#hooks.onChange();
    return job;
  }

  #exited(job: Job): void {
    // The leader is gone; members of its group (`server & wait`-style children) can remain.
    this.#kill(job, 'SIGKILL');
    this.#hooks.onChange();
    if (!job.stopping) {
      this.#hooks.onExit({
        name: job.name,
        code: job.code,
        signal: job.signal,
        tail: job.buffer.tail(RESULT_TAIL_NOTICE),
        notify: !job.watched,
      });
    }
  }

  /** Read after an `await`, where `#disposed` would stay narrowed. */
  #isDisposed(): boolean {
    return this.#disposed;
  }

  #kill(job: Job, signal: NodeJS.Signals): void {
    if (job.pid === undefined) {
      return;
    }
    try {
      this.#deps.kill(-job.pid, signal);
    } catch {
      // the group is already gone
    }
  }

  async #stopJob(job: Job, graceMs: number): Promise<void> {
    if (job.state === 'exited') {
      this.#kill(job, 'SIGKILL');
      return;
    }
    job.markStopping();
    this.#kill(job, 'SIGTERM');
    if (!(await exitedWithin(job, graceMs))) {
      this.#kill(job, 'SIGKILL');
    }
    await job.exited;
    // Members of the group can outlive the leader.
    this.#kill(job, 'SIGKILL');
  }
}
