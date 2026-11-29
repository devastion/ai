import { firstLine } from './format.ts';
import type { MessageData } from './message.ts';

const WAITING_LABELS = {
  select: 'a choice',
  confirm: 'a confirmation',
  input: 'an input',
  editor: 'an editor',
  custom: 'a prompt',
} as const;

/**
 * The part of `ui_prompt_start` and `ui_prompt_end` that this extension reads. Pi 1.7.0 sends
 * `{ type, reason: 'ui_prompt', kind, title? }`. The event has no `blockedKind`: that is an option
 * of `select`/`confirm`/`input`, not part of the event.
 */
export type PromptEvent = {
  readonly kind: keyof typeof WAITING_LABELS;
  readonly title?: string | undefined;
};

/** Start and end events of one dialog carry the same kind and title. */
export function promptKey(event: PromptEvent): string {
  return `${event.kind}\u0000${event.title ?? ''}`;
}

/**
 * The title is shown locally. Pushes get only a generic label, because a dialog title such as a
 * guard prompt can hold the command it asks about.
 */
export function promptData(event: PromptEvent): Pick<MessageData, 'label' | 'pushLabel'> {
  const title = firstLine(event.title ?? '');
  return { label: title === '' ? undefined : title, pushLabel: WAITING_LABELS[event.kind] };
}
