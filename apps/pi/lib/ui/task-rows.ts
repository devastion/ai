import type { Theme } from '@earendil-works/pi-coding-agent';

import { fit, spread } from './layout.ts';
import { statusMark, styles } from './style.ts';
import type { Status } from './style.ts';

export interface TaskRow {
  name: string;
  started: number;
  finished?: number;
  status: Status;
}

const mostTasks = 4;
const elapsedCells = 6;

function rank({ status }: TaskRow): number {
  return status === 'running' ? 0 : status === 'failed' ? 1 : 2;
}

export function taskRows(
  theme: Theme,
  width: number,
  tasks: ReadonlyArray<TaskRow>,
  now: number,
): Array<string> {
  const s = styles(theme);
  const sorted = tasks.toSorted(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 0
        ? a.started - b.started
        : (b.finished ?? 0) - (a.finished ?? 0)),
  );
  const rows = sorted
    .slice(0, mostTasks)
    .map((task) =>
      spread(
        `${statusMark(theme, task.status, task.status === 'running' ? now : undefined)} ${fit(task.name, width - elapsedCells)}`,
        s.meta(
          `${Math.max(0, ((task.finished ?? now) - task.started) / 1000).toFixed(0)}s`,
        ),
        width,
      ),
    );
  if (sorted.length > mostTasks) {
    rows.push(fit(s.meta(`+${sorted.length - mostTasks} more`), width));
  }
  return rows;
}
