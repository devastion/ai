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
    ? state.items
        .map((item) =>
          (item.verify?.trim() ?? '') === ''
            ? line(item)
            : `${line(item)}\n${(item.verify ?? '')
                .split(/\r?\n/u)
                .map((part) => `  verify: ${part}`)
                .join('\n')}`,
        )
        .join('\n')
    : 'No todo items.';
}
export function widget(
  state: TodoState,
  max: number,
  frame: string,
  color: (color: 'accent' | 'dim' | 'success' | 'warning', text: string) => string,
): string[] {
  const done = state.items.filter((item) => item.status === 'done').length;
  const open = state.items.filter((item) => item.status !== 'done' && item.status !== 'cancelled');
  const available = Math.max(0, max - 1);
  const needsOverflow = state.items.length > available;
  const shown = open.slice(
    0,
    Math.max(0, available - (needsOverflow || open.length < state.items.length ? 1 : 0)),
  );
  const hidden = state.items.length - shown.length;
  return [
    color('accent', `☑ Todo ${String(done)}/${String(state.items.length)}`),
    ...shown.map((item) => {
      const icon = item.status === 'in_progress' ? frame : '○';
      const tone = item.status === 'in_progress' ? 'accent' : 'dim';
      const marker = item.status === 'blocked' ? color('warning', '◆') : color(tone, icon);
      return `${marker} #${String(item.id)} ${item.title}${item.note !== undefined && item.note !== '' ? ` — ${item.note}` : ''}`;
    }),
    ...(hidden && shown.length < available
      ? [
          color(
            'dim',
            `+${String(hidden)} ${state.items.length - open.length === hidden ? 'done' : 'more'}`,
          ),
        ]
      : []),
  ];
}
