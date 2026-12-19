import { describe, expect, it } from 'vitest';

import {
  acArgs,
  createArgs,
  findArgs,
  parseTasks,
  statusArgs,
} from '../../lib/backlog.ts';

describe('Backlog CLI mapping', () => {
  it('labels created tasks so a later lookup finds the same issue', () => {
    const args = createArgs({
      id: 7,
      title: 'Add export',
      description: 'Body',
      criteria: ['CSV has headers', 'Empty input exits 0'],
    });
    expect(args).toEqual([
      'task',
      'create',
      'Add export',
      '-d',
      'Body',
      '-l',
      'pi-issue-7',
      '--ac',
      'CSV has headers',
      '--ac',
      'Empty input exits 0',
    ]);
    expect(findArgs(7)).toContain('pi-issue-7');
  });

  it('reads task ids from the --json envelope and ignores bad rows', () => {
    const stdout = JSON.stringify({
      tasks: [{ id: 'TASK-3', status: 'To Do', labels: ['pi-issue-7'] }, 4],
    });
    expect(parseTasks(stdout)).toEqual([{ id: 'TASK-3', status: 'To Do' }]);
    expect(parseTasks('not json')).toEqual([]);
    expect(parseTasks('[]')).toEqual([]);
  });

  it('checks passed criteria and unchecks the rest', () => {
    expect(
      acArgs('TASK-3', [
        { n: 1, passed: true },
        { n: 2, passed: false },
      ]),
    ).toEqual([
      'task',
      'edit',
      'TASK-3',
      '--check-ac',
      '1',
      '--uncheck-ac',
      '2',
    ]);
    expect(statusArgs('TASK-3', 'Done')).toEqual([
      'task',
      'edit',
      'TASK-3',
      '-s',
      'Done',
    ]);
  });
});
