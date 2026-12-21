import { describe, expect, it } from 'vitest';

import {
  outcomeOf,
  parseEvents,
  pickTask,
  stopReason,
  summarize,
  taskPrompt,
} from '../../lib/ralph.ts';
import type { Task } from '../../lib/ralph.ts';

const description =
  '## Acceptance criteria\n- [ ] AC-1: tests pass\n## Checks\n- AC-1: `pnpm test`';

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    description,
    status: 'To Do',
    labels: [],
    ...patch,
  };
}

function bashTurn(id: string, command: string, cost: number) {
  return {
    role: 'assistant',
    usage: { cost: { total: cost } },
    content: [{ type: 'toolCall', id, name: 'bash', arguments: { command } }],
  };
}

function bashResult(id: string, text: string, isError: boolean) {
  return {
    role: 'toolResult',
    toolCallId: id,
    toolName: 'bash',
    isError,
    content: [{ type: 'text', text }],
  };
}

function runLog(messages: Array<unknown>) {
  return [
    JSON.stringify({ type: 'agent_start' }),
    JSON.stringify({ type: 'agent_end', messages, willRetry: false }),
    'not json',
  ].join('\n');
}

describe('ralph loop logic', () => {
  it('takes the first task with the requested status', () => {
    const tasks = [task('1', { status: 'Done' }), task('2'), task('3')];
    expect(pickTask(tasks, 'To Do')?.id).toBe('2');
    expect(pickTask(tasks, 'Blocked')).toBeUndefined();
  });

  it('sums the cost of assistant usage in the run', () => {
    const outcome = outcomeOf(
      parseEvents(
        runLog([bashTurn('a', 'pnpm test', 0.5), bashResult('a', 'ok', false)]),
      ),
    );
    expect(outcome.cost).toBeCloseTo(0.5);
    expect(outcomeOf(parseEvents(runLog([]))).cost).toBe(0);
  });

  it('stops only when the budget is spent', () => {
    expect(stopReason({ spent: 10, budget: 10 })).toBe('budget');
    expect(stopReason({ spent: 9, budget: 10 })).toBeUndefined();
  });

  it('builds a prompt that names the checks to run', () => {
    expect(taskPrompt(task('9'))).toContain('Backlog task 9');
    expect(taskPrompt(task('9'))).toContain('Checks');
  });

  it('summarizes replay outcomes', () => {
    expect(summarize([{ cost: 1 }, { cost: 3 }])).toEqual({
      cases: 2,
      cost: 4,
      meanCost: 2,
    });
  });
});
