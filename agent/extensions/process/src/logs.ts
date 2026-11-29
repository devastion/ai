import { formatDuration, truncate } from '@devastion/pi-lib';
import type { ProcessStatusV1 } from '@devastion/pi-lib';

import type { Job } from './job.ts';
import { MS_PER_SECOND, exitLabel, fail, failWithLines, withLines } from './outcomes.ts';
import type { Outcome } from './outcomes.ts';
import { DEFAULT_LINES, checkLines, checkName, checkRegex, displayCwd } from './validate.ts';
import { exitedWithin } from './wait.ts';

export type LogsParams = {
  readonly name?: string | undefined;
  readonly lines?: number | undefined;
  readonly since?: 'last' | 'start' | undefined;
  readonly filter?: string | undefined;
};

const LIST_COMMAND_CHARS = 60;

/** The `logs` result for one process. `moveCursor` is false for `/ps logs`. */
export function readLogs(job: Job, params: LogsParams, moveCursor: boolean): Outcome {
  const lines = checkLines(params.lines);
  const filter = checkRegex(params.filter, 'filter');
  if (!lines.ok) {
    return fail(lines.error);
  }
  if (!filter.ok) {
    return fail(filter.error);
  }
  const read = job.buffer.read({
    from: params.since === 'start' ? 0 : job.cursor,
    filter: filter.value,
    limit: lines.value,
  });
  if (moveCursor) {
    job.markSeen(read.end);
  }
  const state = job.state === 'running' ? 'running' : `exited ${exitLabel(job)}`;
  const notes = [
    ...(read.dropped > 0
      ? [`${String(read.dropped)} older lines dropped; full log: ${job.logPath}`]
      : []),
    ...(job.logFailure === undefined ? [] : [`log file failed: ${job.logFailure}`]),
  ];
  return withLines(`${job.name} · ${state} · ${String(read.count)} new lines`, [
    ...read.lines,
    ...notes,
  ]);
}

/** `name · pid · running <duration>|exited <code> · <cwd relative> · <command, 60 chars>` */
export function listLine(job: Job, root: string, now: number): string {
  const state =
    job.state === 'running'
      ? `running ${formatDuration((now - job.startedAt) / MS_PER_SECOND)}`
      : `exited ${exitLabel(job)}`;
  const command = truncate(job.command.replaceAll(/\s+/gu, ' '), LIST_COMMAND_CHARS);
  return [job.name, String(job.pid ?? '-'), state, displayCwd(root, job.cwd), command].join(' · ');
}

const SEND_WAIT_MS = 1000;

export function statusEntry(job: Job): ProcessStatusV1['running'][number] {
  const base = { name: job.name, pid: job.pid ?? 0 };
  const port = job.ready?.port;
  return port === undefined ? base : { ...base, port };
}

/** The job called `name`, or the problem as a string (naming the running processes). */
export function findJob(jobs: ReadonlyMap<string, Job>, name: string | undefined): Job | string {
  const checked = checkName(name);
  const job = checked.ok ? jobs.get(checked.value) : undefined;
  if (job !== undefined) {
    return job;
  }
  const running = [...jobs.values()].filter((item) => item.state === 'running');
  const known = running.length === 0 ? 'none' : running.map((item) => item.name).join(', ');
  return `${checked.ok ? `no process named ${checked.value}` : checked.error}. Running: ${known}`;
}

/** Writes one line to stdin and shows the next second of output; an exit meanwhile is an error. */
export async function sendLine(job: Job, input: string | undefined): Promise<Outcome> {
  if (job.state === 'exited') {
    return fail(`${job.name} has exited (code ${exitLabel(job)}); use restart`);
  }
  if (input === undefined) {
    return fail('input is required');
  }
  const before = job.buffer.total;
  job.beginWatch();
  try {
    job.sendInput(`${input}\n`);
    await exitedWithin(job, SEND_WAIT_MS);
  } finally {
    job.endWatch();
  }
  const { lines, end } = job.buffer.read({ from: before, limit: DEFAULT_LINES });
  job.markSeen(end);
  const head = `sent to ${job.name}`;
  // The agent is told here, so no exit notice is due (the job was watched).
  return job.hasExited()
    ? failWithLines(head, [...lines, `${job.name} exited with code ${exitLabel(job)}`])
    : withLines(head, lines);
}

/** One line per process, running or exited. */
export function listJobs(jobs: readonly Job[], root: string, now: number): string {
  return jobs.length === 0
    ? 'No background processes.'
    : jobs.map((job) => listLine(job, root, now)).join('\n');
}
