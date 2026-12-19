import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth } from '@earendil-works/pi-tui';

import { frame, innerWidth } from './frame.ts';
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
  const rows = sorted.slice(0, mostTasks).map((task) => {
    const lead = `${statusMark(theme, task.status, task.status === 'running' ? now : undefined)} `;
    const elapsed = s.meta(
      `${Math.max(0, ((task.finished ?? now) - task.started) / 1000).toFixed(0)}s`,
    );
    // The name gives way first, and a cell is kept between it and the elapsed time.
    const name = fit(
      task.name,
      width - visibleWidth(lead) - visibleWidth(elapsed) - 1,
    );
    return spread(lead + name, elapsed, width);
  });
  if (sorted.length > mostTasks) {
    rows.push(
      fit(styles(theme).meta(`+${sorted.length - mostTasks} more`), width),
    );
  }
  return rows;
}

// Shared by the live Activity HUD and the gallery, so the sample shows the real frame.
export function activityFrame(
  theme: Theme,
  width: number,
  tasks: ReadonlyArray<TaskRow>,
  now: number,
): Array<string> {
  const running = tasks.filter(({ status }) => status === 'running').length;
  return frame(theme, width, taskRows(theme, innerWidth(width), tasks, now), {
    title: 'Activity',
    badge: running ? `${running} running` : '',
    footer: styles(theme).meta('/runs for details'),
  });
}
