// The todo list as pure data: the actions on it, the text the model reads, and the widget lines.

export interface TodoItem {
  id: number;
  text: string;
  done: boolean;
}

export interface TodoState {
  todos: Array<TodoItem>;
  nextId: number;
}

export const EMPTY: TodoState = { todos: [], nextId: 1 };

export type TodoAction = 'add' | 'update' | 'complete' | 'remove' | 'list';

export interface TodoInput {
  action: TodoAction;
  id?: number | undefined;
  text?: string | undefined;
  done?: boolean | undefined;
}

export interface TodoOutcome {
  state: TodoState;
  /** What happened, for the line after the counts. */
  message: string;
  error?: string;
}

export function counts(todos: ReadonlyArray<TodoItem>): string {
  const done = todos.filter((t) => t.done).length;
  return `todo: ${todos.length - done} open, ${done} done (${todos.length} total)`;
}

/** The full list, counts first, then `message` when there is one: the text of every `todo` result. */
export function listText(todos: ReadonlyArray<TodoItem>, message = ''): string {
  return [
    counts(todos),
    ...(message === '' ? [] : [message]),
    ...todos.map((t) => `[${t.done ? 'x' : ' '}] #${t.id}: ${t.text}`),
  ].join('\n');
}

function failure(state: TodoState, error: string): TodoOutcome {
  return { state, message: `Error: ${error}`, error };
}

/** Applies one action; never mutates `state`. */
export function apply(state: TodoState, input: TodoInput): TodoOutcome {
  const text = input.text?.trim();
  if (input.action === 'list') {
    return { state, message: '' };
  }
  if (input.action === 'add') {
    if (!text) {
      return failure(state, 'text is required for add');
    }
    const item: TodoItem = { id: state.nextId, text, done: false };
    return {
      state: { todos: [...state.todos, item], nextId: state.nextId + 1 },
      message: `Added #${item.id}.`,
    };
  }
  if (input.id === undefined) {
    return failure(state, `id is required for ${input.action}`);
  }
  const index = state.todos.findIndex((t) => t.id === input.id);
  const current = state.todos[index];
  if (current === undefined) {
    return failure(state, `no todo #${input.id}`);
  }
  const todos = [...state.todos];
  if (input.action === 'remove') {
    todos.splice(index, 1);
    return { state: { ...state, todos }, message: `Removed #${current.id}.` };
  }
  if (input.action === 'complete') {
    todos[index] = { ...current, done: true };
    return { state: { ...state, todos }, message: `Completed #${current.id}.` };
  }
  if (text === undefined && input.done === undefined) {
    return failure(state, 'update needs text or done');
  }
  todos[index] = {
    ...current,
    text: text || current.text,
    done: input.done ?? current.done,
  };
  return { state: { ...state, todos }, message: `Updated #${current.id}.` };
}

/** Replaces the open items with `steps`, after the done ones. */
export function replaceOpen(
  state: TodoState,
  steps: ReadonlyArray<string>,
): TodoState {
  let nextId = state.nextId;
  const added = steps.map((text): TodoItem => ({
    id: nextId++,
    text,
    done: false,
  }));
  return { todos: [...state.todos.filter((t) => t.done), ...added], nextId };
}

/** What `theme` styles; Pi's Theme provides both. */
export interface WidgetTheme {
  fg(color: 'success' | 'muted', text: string): string;
  strikethrough(text: string): string;
}

export function widgetLines(
  todos: ReadonlyArray<TodoItem>,
  theme: WidgetTheme,
): Array<string> {
  return todos.map((t) =>
    t.done
      ? theme.fg('success', '☑ ') +
        theme.fg('muted', theme.strikethrough(t.text))
      : `${theme.fg('muted', '☐ ')}${t.text}`,
  );
}
