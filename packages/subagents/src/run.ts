// Running Subagents: the child's command line, folding its JSON-mode events into a run record, and a pool that keeps at
// most `maxParallel` children running. Starting the child process is behind `Spawner`, so tests can use a fake.
import type { ChildEvent } from './events.ts';
import { childTools, FORBIDDEN_TOOLS, keepsMcp } from './child-tools.ts';
import type { SubagentDefinition } from './definitions.ts';
import { resolveModel } from './models.ts';
import type { ModelAliases } from './models.ts';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  turns: number;
}

export type RunStatus = 'pending' | 'running' | 'completed' | 'failed';

/** One Subagent run, as the parent model and the user see it. */
export interface RunRecord {
  definition: string;
  task: string;
  status: RunStatus;
  /** What the Subagent did last, for the progress display. */
  lastActivity: string;
  /** The Subagent's final message. */
  output: string;
  /** Why the run failed. */
  error: string | undefined;
  /** The `--model` the child got; undefined: its own default. */
  model: string | undefined;
  usage: Usage;
}

export interface ChildInvocation {
  /** Command-line arguments after the binary. */
  args: Array<string>;
  cwd: string;
  env: Record<string, string>;
}

export interface ChildExit {
  code: number | null;
  signal: string | null;
  spawnError: string | undefined;
  timedOut: boolean;
  aborted: boolean;
  stderr: string;
}

/** Starts the child, calls `onEvent` with each JSON line of its stdout, and resolves when it has exited. */
export type Spawner = (
  invocation: ChildInvocation,
  options: {
    signal: AbortSignal | undefined;
    timeoutMs: number;
    onEvent: (event: ChildEvent) => void;
  },
) => Promise<ChildExit>;

export interface RunContext {
  spawn: Spawner;
  cwd: string;
  env: Record<string, string>;
  /** Names of every tool the Agent has. */
  availableTools: ReadonlyArray<string>;
  /** `provider/model` of the session, for definitions that name no model or an unmapped alias. */
  sessionModel: string | undefined;
  aliases: ModelAliases;
  /** Whether the project's own files are trusted; the child gets the same decision. */
  projectTrusted: boolean;
  timeoutMs: number;
  signal: AbortSignal | undefined;
}

export interface Job {
  definition: SubagentDefinition;
  task: string;
}

const STDERR_TAIL = 1000;

function emptyUsage(): Usage {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    turns: 0,
  };
}

export function newRecord(job: Job): RunRecord {
  return {
    definition: job.definition.name,
    task: job.task,
    status: 'pending',
    lastActivity: 'waiting to start',
    output: '',
    error: undefined,
    model: undefined,
    usage: emptyUsage(),
  };
}

/** The command-line arguments of the child for `job`. */
export function childArgs(job: Job, context: RunContext): Array<string> {
  const { definition } = job;
  const tools = childTools(definition.tools, context.availableTools);
  const model = resolveModel(
    definition.model,
    context.aliases,
    context.sessionModel,
  );
  return [
    '--mode',
    'json',
    '--print',
    '--no-session',
    '--offline',
    context.projectTrusted ? '--approve' : '--no-approve',
    ...(model === undefined ? [] : ['--model', model]),
    // An explicit allowlist: the child is never trusted to filter its own tools.
    ...(tools.length > 0 ? ['--tools', tools.join(',')] : ['--no-tools']),
    '--exclude-tools',
    FORBIDDEN_TOOLS.join(','),
    ...(keepsMcp(definition.tools, tools) ? [] : ['--no-mcp']),
    ...(definition.prompt === ''
      ? []
      : ['--append-system-prompt', definition.prompt]),
    `Task: ${job.task}`,
  ];
}

function previewArgs(args: unknown): string {
  if (typeof args !== 'object' || args === null) {
    return '';
  }
  const first = Object.values(args).find(
    (value): value is string => typeof value === 'string',
  );
  const text = (first ?? '').replaceAll(/\s+/g, ' ').trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

/** What the child said about how it stopped, from its last assistant message. */
interface Stop {
  reason: string | undefined;
  error: string | undefined;
}

/** Folds one event of the child into `record`; returns the child's reported stop when the event has one. */
function applyEvent(record: RunRecord, event: ChildEvent): Stop | undefined {
  if (event.type === 'tool_execution_start') {
    record.lastActivity = `${event.toolName} ${previewArgs(event.args)}`.trim();
    return undefined;
  }
  const { message } = event;
  const { usage } = message;
  record.usage.turns += 1;
  record.usage.input += usage?.input ?? 0;
  record.usage.output += usage?.output ?? 0;
  record.usage.cacheRead += usage?.cacheRead ?? 0;
  record.usage.cacheWrite += usage?.cacheWrite ?? 0;
  record.usage.cost += usage?.cost?.total ?? 0;
  record.model ??= message.model;
  const text = message.content
    .map((part) => (part.type === 'text' ? (part.text ?? '') : ''))
    .join('')
    .trim();
  if (text !== '') {
    record.output = text;
    record.lastActivity = 'writing the result';
  }
  return { reason: message.stopReason, error: message.errorMessage };
}

function failure(
  exit: ChildExit,
  stop: Stop | undefined,
  timeoutMs: number,
): string | undefined {
  if (exit.aborted) {
    return 'The Subagent was aborted.';
  }
  if (exit.timedOut) {
    return `The Subagent timed out after ${Math.round(timeoutMs / 1000)} seconds.`;
  }
  if (exit.spawnError !== undefined) {
    return `The Subagent could not start: ${exit.spawnError}`;
  }
  const stderr = exit.stderr.trim().slice(-STDERR_TAIL);
  const detail = stderr === '' ? '' : `\n${stderr}`;
  if (exit.signal !== null) {
    return `The Subagent was terminated by signal ${exit.signal}.${detail}`;
  }
  if (exit.code !== 0) {
    return `The Subagent exited with code ${String(exit.code)}.${detail}`;
  }
  if (stop?.reason === 'error' || stop?.reason === 'aborted') {
    return `The Subagent's model run ended with ${stop.reason}: ${stop.error ?? 'no message'}`;
  }
  return undefined;
}

/** Runs one Subagent; `onChange` is called whenever `record` changes. */
export async function runOne(
  job: Job,
  context: RunContext,
  record: RunRecord,
  onChange: () => void,
): Promise<void> {
  if (context.signal?.aborted === true) {
    record.status = 'failed';
    record.error = 'The Subagent was aborted before it started.';
    onChange();
    return;
  }
  record.status = 'running';
  record.lastActivity = 'starting';
  record.model = resolveModel(
    job.definition.model,
    context.aliases,
    context.sessionModel,
  );
  onChange();
  let stop: Stop | undefined;
  const exit = await context
    .spawn(
      {
        args: childArgs(job, context),
        cwd: context.cwd,
        env: context.env,
      },
      {
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        onEvent: (event) => {
          stop = applyEvent(record, event) ?? stop;
          onChange();
        },
      },
    )
    .catch((error: unknown): ChildExit => ({
      code: null,
      signal: null,
      spawnError: error instanceof Error ? error.message : String(error),
      timedOut: false,
      aborted: false,
      stderr: '',
    }));
  const error = failure(exit, stop, context.timeoutMs);
  record.status = error === undefined ? 'completed' : 'failed';
  record.error = error;
  record.lastActivity = error === undefined ? 'done' : 'failed';
  onChange();
}

/** Runs every job with at most `maxParallel` children at once; the records come back in job order. */
export async function runAll(
  jobs: ReadonlyArray<Job>,
  context: RunContext,
  maxParallel: number,
  onChange: (records: ReadonlyArray<RunRecord>) => void,
): Promise<Array<RunRecord>> {
  const records = jobs.map((job) => newRecord(job));
  const notify = (): void => {
    onChange(records);
  };
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      const index = next++;
      const job = jobs[index];
      const record = records[index];
      if (job !== undefined && record !== undefined) {
        await runOne(job, context, record, notify);
      }
    }
  };
  const workers = Array.from(
    { length: Math.max(1, Math.min(maxParallel, jobs.length)) },
    () => worker(),
  );
  await Promise.all(workers);
  return records;
}
