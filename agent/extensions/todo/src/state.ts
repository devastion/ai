const MAX_TITLE = 120;
const MAX_ITEMS = 50;
const MAX_NOTE = 300;

export type Status = 'pending' | 'in_progress' | 'done' | 'blocked' | 'cancelled';
export type Source = 'agent' | 'user' | 'plan';
export type Item = {
  id: number;
  title: string;
  status: Status;
  note?: string;
  verify?: string;
  source: Source;
};
export type TodoState = {
  items: Item[];
  nextId: number;
  link?: { repo: string; issue: number };
};
export type InputItem = { title: string; verify?: string };
export type Action =
  | { action: 'set'; items: InputItem[]; source?: Source }
  | { action: 'add'; items: InputItem[]; source?: Source }
  | { action: 'update'; id: number; status?: Status; title?: string; note?: string }
  | { action: 'remove'; id: number }
  | { action: 'list' };

export function emptyState(): TodoState {
  return { items: [], nextId: 1 };
}

function validTitle(title: string): boolean {
  return title.trim().length > 0 && title.length <= MAX_TITLE;
}

// The action dispatcher validates each independent state transition.
// oxlint-disable-next-line eslint/complexity
export function applyAction(state: TodoState, action: Action): TodoState {
  if (action.action === 'list') {
    return state;
  }
  if (action.action === 'set' || action.action === 'add') {
    if (
      action.action === 'set' &&
      state.items.some(
        (item) => item.source === 'plan' && item.status !== 'done' && item.status !== 'cancelled',
      )
    ) {
      throw new Error('The list comes from an approved plan; use update or add, not set.');
    }
    if (
      action.action === 'set' &&
      state.items.some(
        (item) => item.source === 'user' && item.status !== 'done' && item.status !== 'cancelled',
      )
    ) {
      throw new Error('The list contains unfinished user todos; use update or add, not set.');
    }
    if (action.items.some((item) => !validTitle(item.title))) {
      throw new Error('Titles must be between 1 and 120 characters.');
    }
    const existing = action.action === 'set' ? [] : state.items;
    if (existing.length + action.items.length > MAX_ITEMS) {
      throw new Error('A list may contain at most 50 items.');
    }
    const items: Item[] = action.items.map((item, index) => ({
      id: state.nextId + index,
      title: item.title,
      status: 'pending',
      source: action.source ?? 'agent',
      ...(item.verify === undefined ? {} : { verify: item.verify }),
    }));
    return { ...state, items: [...existing, ...items], nextId: state.nextId + items.length };
  }
  const item = state.items.find((candidate) => candidate.id === action.id);
  if (item === undefined) {
    throw new Error(`Todo #${String(action.id)} not found.`);
  }
  if (action.action === 'remove') {
    return { ...state, items: state.items.filter((candidate) => candidate.id !== action.id) };
  }
  if (action.title !== undefined && !validTitle(action.title)) {
    throw new Error('Titles must be between 1 and 120 characters.');
  }
  if (action.note !== undefined && action.note.length > MAX_NOTE) {
    throw new Error('Notes must be at most 300 characters.');
  }
  const updated = {
    ...item,
    ...(action.title === undefined ? {} : { title: action.title }),
    ...(action.status === undefined ? {} : { status: action.status }),
    ...(action.note === undefined ? {} : { note: action.note }),
  };
  if (
    (updated.status === 'blocked' || updated.status === 'cancelled') &&
    (updated.note?.trim().length ?? 0) === 0
  ) {
    throw new Error('Blocked and cancelled items require a note.');
  }
  if (updated.status === 'in_progress') {
    const other = state.items.find(
      (candidate) => candidate.id !== item.id && candidate.status === 'in_progress',
    );
    if (other !== undefined) {
      throw new Error(
        `#${String(other.id)} is in progress; mark it done, blocked or pending first.`,
      );
    }
  }
  return {
    ...state,
    items: state.items.map((candidate) => (candidate.id === item.id ? updated : candidate)),
  };
}
