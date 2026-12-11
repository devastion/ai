import type { RunRecord, Usage } from './run.ts';

export const MAX_OUTPUT_LINES = 2000;
export const MAX_OUTPUT_BYTES = 50 * 1024;
const LABEL_TASK_LENGTH = 80;

export function truncateOutput(text: string): string {
  const lines = text.split('\n');
  const totalBytes = Buffer.byteLength(text, 'utf8');
  if (lines.length <= MAX_OUTPUT_LINES && totalBytes <= MAX_OUTPUT_BYTES) {
    return text;
  }
  let kept = lines.slice(0, MAX_OUTPUT_LINES).join('\n');
  if (Buffer.byteLength(kept, 'utf8') > MAX_OUTPUT_BYTES) {
    kept = Buffer.from(kept, 'utf8')
      .subarray(0, MAX_OUTPUT_BYTES)
      .toString('utf8')
      .replace(/\uFFFD$/, '');
  }
  const keptLines = kept.split('\n').length;
  const keptBytes = Buffer.byteLength(kept, 'utf8');
  return `${kept}\n\n[Output truncated: kept the first ${keptLines} of ${lines.length} lines and ${keptBytes} of ${totalBytes} bytes.]`;
}

export function label(record: RunRecord): string {
  const task = record.task.replaceAll(/\s+/g, ' ').trim();
  const shown =
    task.length > LABEL_TASK_LENGTH
      ? `${task.slice(0, LABEL_TASK_LENGTH)}…`
      : task;
  return `[${record.definition}] ${shown}`;
}

export function itemText(record: RunRecord): string {
  if (record.status === 'failed') {
    const partial =
      record.output === ''
        ? ''
        : `\n\nOutput before the failure:\n${truncateOutput(record.output)}`;
    return `${label(record)}\nERROR: ${record.error ?? 'The Subagent failed.'}${partial}`;
  }
  return `${label(record)}\n\n${truncateOutput(record.output === '' ? '(no output)' : record.output)}`;
}

export function progressText(records: ReadonlyArray<RunRecord>): string {
  return records
    .map(
      (record) =>
        `${record.definition}: ${record.status}${record.status === 'running' ? ` (${record.lastActivity})` : ''}`,
    )
    .join('\n');
}

export function totalUsage(records: ReadonlyArray<RunRecord>): Usage {
  const total: Usage = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    turns: 0,
  };
  for (const { usage } of records) {
    total.input += usage.input;
    total.output += usage.output;
    total.cacheRead += usage.cacheRead;
    total.cacheWrite += usage.cacheWrite;
    total.cost += usage.cost;
    total.turns += usage.turns;
  }
  return total;
}
