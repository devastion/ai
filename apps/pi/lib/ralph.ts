import { asRecord } from '@devastion/shared/json';

import { checks } from './criteria.ts';
import type { Check } from './criteria.ts';
import { collectRuns, passedRun } from './verify.ts';
import type { CheckRun, RunMessage } from './verify.ts';

export const needsHuman = 'needs-human';
export const maxFailures = 3;

export interface Task {
  id: string;
  title: string;
  description: string;
  status: string;
  labels: ReadonlyArray<string>;
}

// Tasks are taken in list order. A stuck task gets the needs-human label and
// is never picked again, so one blocked issue cannot stall the loop.
export function pickTask(
  tasks: ReadonlyArray<Task>,
  status: string,
): Task | undefined {
  return tasks.find(
    (task) => task.status === status && !task.labels.includes(needsHuman),
  );
}

export function parseEvents(jsonl: string): Array<Record<string, unknown>> {
  return jsonl.split('\n').flatMap((line) => {
    try {
      const record = asRecord(JSON.parse(line));
      return record ? [record] : [];
    } catch {
      return [];
    }
  });
}

export interface Outcome {
  gate: boolean;
  runs: Array<CheckRun>;
  cost: number;
}

// The gate uses the bash results pi recorded in the run's final messages, not
// the model's summary. Cost is the sum of assistant usage in the run.
export function outcomeOf(
  events: ReadonlyArray<Record<string, unknown>>,
  checkList: ReadonlyArray<Check>,
): Outcome {
  const end = events.findLast((event) => event.type === 'agent_end');
  const records = Array.isArray(end?.messages)
    ? end.messages.flatMap((item: unknown) => {
        const record = asRecord(item);
        return record ? [record] : [];
      })
    : [];
  const runs = collectRuns(records.map(toRunMessage), checkList);
  const cost = records.reduce((total, record) => {
    const value = asRecord(asRecord(record.usage)?.cost)?.total;
    return total + (typeof value === 'number' ? value : 0);
  }, 0);
  return {
    gate:
      checkList.length > 0 &&
      checkList.every((check) =>
        runs.some((run) => run.n === check.n && passedRun(run)),
      ),
    runs,
    cost,
  };
}

function toRunMessage(record: Record<string, unknown>): RunMessage {
  return {
    role: typeof record.role === 'string' ? record.role : '',
    content: record.content,
    toolCallId:
      typeof record.toolCallId === 'string' ? record.toolCallId : undefined,
    toolName: typeof record.toolName === 'string' ? record.toolName : undefined,
    isError: record.isError === true,
  };
}

export function checksIn(description: string): Array<Check> {
  return checks(description);
}

export function stopReason(state: {
  spent: number;
  budget: number;
  failuresInRow: number;
}): 'budget' | 'failures' | undefined {
  if (state.spent >= state.budget) {
    return 'budget';
  }
  if (state.failuresInRow >= maxFailures) {
    return 'failures';
  }
  return undefined;
}

export function taskPrompt(task: Task): string {
  return [
    `Implement Backlog task ${task.id}: ${task.title}.`,
    'The task description is the spec. Work only in this repository.',
    'Run each command in its Checks section exactly as written, with bash, after your change.',
    'Do not commit, push or edit files outside the task scope.',
    '',
    task.description,
  ].join('\n');
}

export interface Summary {
  cases: number;
  passed: number;
  cost: number;
  meanCost: number;
}

// Replay scoring over outcomes of closed tasks.
export function summarize(outcomes: ReadonlyArray<Outcome>): Summary {
  const cost = outcomes.reduce((total, item) => total + item.cost, 0);
  const passed = outcomes.filter((item) => item.gate).length;
  return {
    cases: outcomes.length,
    passed,
    cost,
    meanCost: outcomes.length ? cost / outcomes.length : 0,
  };
}
