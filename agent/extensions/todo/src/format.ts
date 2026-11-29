import type { Item, TodoState } from './state.ts';

const marks = {
  pending: '[ ]',
  in_progress: '[>]',
  done: '[x]',
  blocked: '[!]',
  cancelled: '[-]',
} as const;
export function line(item: Item): string {
  return `${marks[item.status]} #${String(item.id)} ${item.title}${item.note !== undefined && item.note !== '' ? ` — ${item.note}` : ''}`;
}
export function list(state: TodoState): string {
  return state.items.length > 0
    ? state.items.map((item) => line(item)).join('\n')
    : 'No todo items.';
}
export function widget(state: TodoState, max: number): string[] {
  const done = state.items.filter((item) => item.status === 'done').length;
  const open = state.items.filter((item) => item.status !== 'done' && item.status !== 'cancelled');
  const finished = state.items.length - open.length;
  const available = Math.max(0, max - 1);
  const shown = open.slice(0, Math.max(0, available - (finished ? 1 : 0)));
  const hidden = state.items.length - shown.length;
  return [
    `Todo ${String(done)}/${String(state.items.length)}`,
    ...shown.map((item) => line(item)),
    ...(hidden && shown.length < available
      ? [`+${String(hidden)} ${finished === hidden ? 'done' : 'more'}`]
      : []),
  ];
}
