/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's theme and component types are mutable platform types */
import type { Theme } from '@earendil-works/pi-coding-agent';
import { Text } from '@earendil-works/pi-tui';
import type { Component } from '@earendil-works/pi-tui';

import type { AskUserDetails } from './types.ts';

type Asked = { header: string; question: string; options: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function isDetails(value: unknown): value is AskUserDetails {
  return isRecord(value) && Array.isArray(value['answers']) && Array.isArray(value['questions']);
}

/** Streaming arguments can be partial, so read them as unknown. */
export function partialQuestions(args: unknown): Asked[] {
  const raw = isRecord(args) ? args['questions'] : undefined;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => {
      const options = Array.isArray(item['options']) ? item['options'] : [];
      return {
        header: text(item['header']),
        question: text(item['question']),
        options: options.map((option) => (isRecord(option) ? text(option['label']) : '')),
      };
    });
}

function answerSummary(details: AskUserDetails, index: number): string {
  const answer = details.answers[index];
  if (answer === undefined) {
    return '';
  }
  return [...answer.selected, ...(answer.other === undefined ? [] : [answer.other])].join(', ');
}

const STATUS_LINES = {
  cancelled: '(cancelled)',
  timeout: '(timeout)',
  unavailable: '(no user)',
} as const;

function collapsed(details: AskUserDetails): string[] {
  if (details.status !== 'answered') {
    return [STATUS_LINES[details.status]];
  }
  return details.questions.map((q, i) => `${q.header} → ${answerSummary(details, i)}`);
}

type Context = { readonly details: AskUserDetails; readonly theme: Theme };

function expandedQuestion(context: Context, asked: Asked | undefined, index: number): string[] {
  const { details, theme } = context;
  const answer = details.answers[index];
  const head = details.questions[index];
  const options = (asked?.options ?? []).map((label) =>
    answer?.selected.includes(label) === true
      ? theme.fg('success', `  ✓ ${label}`)
      : theme.fg('muted', `    ${label}`),
  );
  const free = answer?.other === undefined ? [] : [theme.fg('success', `  ✎ ${answer.other}`)];
  return [theme.bold(`${head?.header ?? ''}: ${head?.question ?? ''}`), ...options, ...free];
}

function expanded(details: AskUserDetails, args: unknown, theme: Theme): string[] {
  if (details.status !== 'answered') {
    return collapsed(details);
  }
  const asked = partialQuestions(args);
  return details.questions.flatMap((_, index) =>
    expandedQuestion({ details, theme }, asked[index], index),
  );
}

export function renderCall(args: unknown, theme: Theme, name: string): Component {
  const headers = partialQuestions(args)
    .map((question) => question.header)
    .filter((header) => header !== '');
  const title = theme.fg('toolTitle', theme.bold(name));
  return new Text(headers.length === 0 ? title : `${title} ${headers.join(' · ')}`, 0, 0);
}

export function renderOutcome(
  result: { readonly details?: unknown },
  view: { readonly expanded: boolean; readonly isPartial: boolean },
  context: { readonly theme: Theme; readonly args: unknown },
): Component {
  const { theme, args } = context;
  if (view.isPartial) {
    return new Text(theme.fg('muted', 'waiting for answer…'), 0, 0);
  }
  const { details } = result;
  if (!isDetails(details)) {
    return new Text('', 0, 0);
  }
  const lines = view.expanded ? expanded(details, args, theme) : collapsed(details);
  return new Text(lines.join('\n'), 0, 0);
}
