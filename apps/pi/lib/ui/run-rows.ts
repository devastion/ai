import type { Theme } from '@earendil-works/pi-coding-agent';

import { outcomeStatus, statusMark } from './style.ts';
import type { TableColumn } from './table.ts';

export const runColumns: ReadonlyArray<TableColumn> = [
  { header: 'OPERATION', width: 'flex' },
  { header: 'STATUS', width: 14 },
  { header: 'TIME', width: 8, align: 'right' },
];

// The mark and the outcome in words, as shown in the runs table and its details.
export function outcomeText(
  theme: Theme,
  outcome: string,
  at?: number,
): string {
  return `${statusMark(theme, outcomeStatus(outcome), at)} ${outcome.replaceAll('_', ' ')}`;
}
