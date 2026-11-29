import { basename } from 'node:path';

import { formatDuration, truncate } from '@devastion/pi-lib';

import { firstLine } from './format.ts';
import type { Kind, Message } from './types.ts';

const SUMMARY_MAX_CHARS = 120;
const DEFAULT_LABEL = 'a question';

export type MessageData = {
  readonly cwd: string;
  readonly sessionName?: string | undefined;
  readonly durationSec?: number | undefined;
  /** Text of the last assistant message; `done` shows its first line. */
  readonly summaryText?: string | undefined;
  /** What the dialog asks, from its title. Local channels only: it can hold command text. */
  readonly label?: string | undefined;
  /** Generic dialog description that is safe to push, e.g. `a confirmation`. */
  readonly pushLabel?: string | undefined;
  readonly subagentName?: string | undefined;
  /** Replaces the event line and drops the summary (`/notify test`). */
  readonly override?: string | undefined;
};

const TIMED_LINES = {
  done: { bare: 'Done', timed: 'Done in' },
  aborted: { bare: 'Stopped', timed: 'Stopped after' },
  error: { bare: 'Failed', timed: 'Failed after' },
} as const;

function timedLine(kind: keyof typeof TIMED_LINES, durationSec: number | undefined): string {
  const lines = TIMED_LINES[kind];
  return durationSec === undefined ? lines.bare : `${lines.timed} ${formatDuration(durationSec)}`;
}

function eventLine(kind: Kind, data: MessageData, forPush: boolean): string {
  if (kind === 'waiting') {
    const label = forPush ? data.pushLabel : (data.label ?? data.pushLabel);
    return `Waiting for you: ${label ?? DEFAULT_LABEL}`;
  }
  if (kind === 'subagent-done') {
    return `Subagent ${data.subagentName ?? ''} finished`.replace('  ', ' ');
  }
  return timedLine(kind, data.durationSec);
}

function summaryLine(kind: Kind, data: MessageData): string {
  if (kind !== 'done' || data.summaryText === undefined) {
    return '';
  }
  return truncate(firstLine(data.summaryText), SUMMARY_MAX_CHARS);
}

/** `pi · <session name>`, or `pi · <directory name>` for an unnamed session. */
export function buildTitle(data: MessageData): string {
  const name = data.sessionName?.trim() ?? '';
  return `pi · ${name === '' ? basename(data.cwd) : name}`;
}

export function buildMessage(kind: Kind, data: MessageData): Message {
  const title = buildTitle(data);
  if (data.override !== undefined) {
    return { title, body: data.override, pushBody: data.override };
  }
  const event = eventLine(kind, data, false);
  const summary = summaryLine(kind, data);
  return {
    title,
    body: summary === '' ? event : `${event}\n${summary}`,
    pushBody: eventLine(kind, data, true),
  };
}
