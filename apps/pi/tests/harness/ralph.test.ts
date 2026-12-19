import { describe, expect, it } from 'vitest';

import {
  checksIn,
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
  it('takes the first matching task that is not stuck', () => {
    const tasks = [
      task('1', { labels: ['needs-human'] }),
      task('2', { status: 'Done' }),
      task('3'),
    ];
    expect(pickTask(tasks, 'To Do')?.id).toBe('3');
    expect(pickTask(tasks, 'Blocked')).toBeUndefined();
  });

  it('gates on bash results recorded by pi, not on model text', () => {
    const checks = checksIn(description);
    const passing = outcomeOf(
      parseEvents(
        runLog([bashTurn('a', 'pnpm test', 0.5), bashResult('a', 'ok', false)]),
      ),
      checks,
    );
    expect(passing.gate).toBe(true);
    expect(passing.cost).toBeCloseTo(0.5);

    const claimed = outcomeOf(
      parseEvents(
        runLog([
          { role: 'assistant', content: [{ type: 'text', text: 'AC-1 PASS' }] },
        ]),
      ),
      checks,
    );
    expect(claimed.gate).toBe(false);

    const failed = outcomeOf(
      parseEvents(
        runLog([
          bashTurn('a', 'pnpm test', 0),
          bashResult('a', 'Command exited with code 1', true),
        ]),
      ),
      checks,
    );
    expect(failed.gate).toBe(false);
  });

  it('never passes a task without checks', () => {
    expect(outcomeOf(parseEvents(runLog([])), []).gate).toBe(false);
  });

  it('stops on budget or three failures in a row', () => {
    expect(stopReason({ spent: 10, budget: 10, failuresInRow: 0 })).toBe(
      'budget',
    );
    expect(stopReason({ spent: 1, budget: 10, failuresInRow: 3 })).toBe(
      'failures',
    );
    expect(stopReason({ spent: 1, budget: 10, failuresInRow: 2 })).toBe(
      undefined,
    );
  });

  it('builds a prompt that names the checks to run', () => {
    expect(taskPrompt(task('9'))).toContain('Backlog task 9');
    expect(taskPrompt(task('9'))).toContain('Checks');
  });

  it('summarizes replay outcomes', () => {
    expect(
      summarize([
        { gate: true, runs: [], cost: 1 },
        { gate: false, runs: [], cost: 3 },
      ]),
    ).toEqual({ cases: 2, passed: 1, cost: 4, meanCost: 2 });
  });
});
