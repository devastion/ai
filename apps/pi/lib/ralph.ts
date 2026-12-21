import { asRecord } from '@devastion/shared/json';

export interface Task {
  id: string;
  title: string;
  description: string;
  status: string;
  labels: ReadonlyArray<string>;
}

// Tasks are taken in list order.
export function pickTask(
  tasks: ReadonlyArray<Task>,
  status: string,
): Task | undefined {
  return tasks.find((task) => task.status === status);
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
  cost: number;
}

// Cost is the sum of assistant usage in the run.
export function outcomeOf(
  events: ReadonlyArray<Record<string, unknown>>,
): Outcome {
  const end = events.findLast((event) => event.type === 'agent_end');
  const records = Array.isArray(end?.messages)
    ? end.messages.flatMap((item: unknown) => {
        const record = asRecord(item);
        return record ? [record] : [];
      })
    : [];
  const cost = records.reduce((total, record) => {
    const value = asRecord(asRecord(record.usage)?.cost)?.total;
    return total + (typeof value === 'number' ? value : 0);
  }, 0);
  return { cost };
}

export function stopReason(state: {
  spent: number;
  budget: number;
}): 'budget' | undefined {
  return state.spent >= state.budget ? 'budget' : undefined;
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
  cost: number;
  meanCost: number;
}

// Replay scoring over outcomes of closed tasks.
export function summarize(outcomes: ReadonlyArray<Outcome>): Summary {
  const cost = outcomes.reduce((total, item) => total + item.cost, 0);
  return {
    cases: outcomes.length,
    cost,
    meanCost: outcomes.length ? cost / outcomes.length : 0,
  };
}
