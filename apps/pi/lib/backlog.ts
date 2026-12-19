import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { asRecord } from '@devastion/shared/json';

// Backlog.md CLI (npm backlog.md), per CLI-INSTRUCTIONS.md. The CLI is the
// only writer; tasks are read back with --json.
export type BacklogTask = { id: string; status: string };

export function hasBacklog(cwd: string): boolean {
  return ['backlog', '.backlog', 'backlog.config.yml'].some((name) =>
    existsSync(join(cwd, name)),
  );
}

// The label links a task to its pi issue without a schema change.
export function issueLabel(id: number): string {
  return `pi-issue-${id}`;
}

export function createArgs(input: {
  id: number;
  title: string;
  description: string;
  criteria: ReadonlyArray<string>;
}): Array<string> {
  return [
    'task',
    'create',
    input.title,
    '-d',
    input.description,
    '-l',
    issueLabel(input.id),
    ...input.criteria.flatMap((text) => ['--ac', text]),
  ];
}

export function findArgs(id: number): Array<string> {
  return ['task', 'list', '--labels', issueLabel(id), '--json'];
}

// `task list --json` prints `{ tasks: [...] }`.
export function parseTasks(stdout: string): Array<BacklogTask> {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return [];
  }
  const tasks = asRecord(value)?.tasks;
  if (!Array.isArray(tasks)) {
    return [];
  }
  return tasks.flatMap((item: unknown) => {
    const row = asRecord(item);
    if (!row || typeof row.id !== 'string') {
      return [];
    }
    return [
      {
        id: row.id,
        status: typeof row.status === 'string' ? row.status : '',
      },
    ];
  });
}

// Criteria are numbered from 1 in creation order, matching AC-1..AC-k.
export function acArgs(
  taskId: string,
  results: ReadonlyArray<{ n: number; passed: boolean }>,
): Array<string> {
  return [
    'task',
    'edit',
    taskId,
    ...results.flatMap(({ n, passed }) => [
      passed ? '--check-ac' : '--uncheck-ac',
      String(n),
    ]),
  ];
}

export function notesArgs(taskId: string, text: string): Array<string> {
  return ['task', 'edit', taskId, '--append-notes', text];
}

export function statusArgs(taskId: string, status: string): Array<string> {
  return ['task', 'edit', taskId, '-s', status];
}
