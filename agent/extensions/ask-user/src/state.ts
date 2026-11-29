import type { AnswerDetail, Question } from './types.ts';

export type KeyName =
  | 'up'
  | 'down'
  | 'space'
  | 'enter'
  | 'left'
  | 'right'
  | 'tab'
  | 'shift-tab'
  | 'escape'
  | 'backspace';

export type Key = { readonly kind: KeyName } | { readonly kind: 'char'; readonly text: string };

export type DialogState = {
  readonly questions: readonly Question[];
  readonly context: string | undefined;
  /** Current question, or `questions.length` for the review screen. */
  readonly index: number;
  readonly cursor: number;
  /** Selected option indexes per question. */
  readonly selected: ReadonlyArray<readonly number[]>;
  /** Committed free text per question; empty when none. */
  readonly other: readonly string[];
  readonly answered: readonly boolean[];
  /** The inline Other… input while open. */
  readonly input: string | undefined;
  readonly outcome: 'submitted' | 'cancelled' | undefined;
};

type Handler = (state: DialogState) => DialogState;

function replaceAt<T>(items: readonly T[], index: number, value: T): T[] {
  return items.map((item, at) => (at === index ? value : item));
}

function ascending(a: number, b: number): number {
  return a - b;
}

function rowCount(question: Question): number {
  return question.options.length + (question.allowOther === false ? 0 : 1);
}

function otherRow(question: Question): number | undefined {
  return question.allowOther === false ? undefined : question.options.length;
}

function startCursor(
  state: Pick<DialogState, 'questions' | 'selected' | 'other'>,
  index: number,
): number {
  const question = state.questions[index];
  if (question === undefined) {
    return 0;
  }
  const chosen = state.selected[index]?.[0];
  if (chosen !== undefined) {
    return chosen;
  }
  if ((state.other[index] ?? '') !== '') {
    return otherRow(question) ?? 0;
  }
  const recommended = question.options.findIndex((option) => option.recommended === true);
  return Math.max(recommended, 0);
}

export function createState(questions: readonly Question[], context?: string): DialogState {
  const base = {
    questions,
    selected: questions.map((): readonly number[] => []),
    other: questions.map(() => ''),
  };
  return {
    ...base,
    context,
    index: 0,
    cursor: startCursor(base, 0),
    answered: questions.map(() => false),
    input: undefined,
    outcome: undefined,
  };
}

export function isEditing(state: DialogState): boolean {
  return state.input !== undefined;
}

export function isReview(state: DialogState): boolean {
  return state.index >= state.questions.length;
}

export function currentQuestion(state: DialogState): Question | undefined {
  return state.questions[state.index];
}

export function firstUnanswered(state: DialogState): number {
  return state.answered.indexOf(false);
}

function goTo(state: DialogState, index: number): DialogState {
  const target = Math.min(Math.max(index, 0), state.questions.length);
  return { ...state, index: target, cursor: startCursor(state, target), input: undefined };
}

function isFilled(state: DialogState, index: number): boolean {
  return (state.selected[index]?.length ?? 0) > 0 || (state.other[index] ?? '') !== '';
}

function setAnswered(state: DialogState, index: number): DialogState {
  return { ...state, answered: replaceAt(state.answered, index, isFilled(state, index)) };
}

function move(state: DialogState, delta: number): DialogState {
  const question = currentQuestion(state);
  if (question === undefined) {
    return state;
  }
  const rows = rowCount(question);
  return { ...state, cursor: (state.cursor + delta + rows) % rows };
}

function select(state: DialogState): DialogState {
  const question = currentQuestion(state);
  if (question === undefined) {
    return state;
  }
  const { index, cursor } = state;
  if (question.multiSelect === true) {
    const chosen = state.selected[index] ?? [];
    const next = chosen.includes(cursor)
      ? chosen.filter((at) => at !== cursor)
      : [...chosen, cursor].toSorted(ascending);
    return setAnswered({ ...state, selected: replaceAt(state.selected, index, next) }, index);
  }
  return setAnswered(
    {
      ...state,
      selected: replaceAt(state.selected, index, [cursor]),
      other: replaceAt(state.other, index, ''),
    },
    index,
  );
}

function openInput(state: DialogState): DialogState {
  return { ...state, input: state.other[state.index] ?? '' };
}

function onOtherRow(state: DialogState): boolean {
  const question = currentQuestion(state);
  return question !== undefined && otherRow(question) === state.cursor;
}

function confirm(state: DialogState): DialogState {
  const question = currentQuestion(state);
  if (question === undefined) {
    return state;
  }
  if (onOtherRow(state)) {
    return openInput(state);
  }
  if (question.multiSelect === true) {
    return isFilled(state, state.index)
      ? goTo(setAnswered(state, state.index), state.index + 1)
      : state;
  }
  return goTo(select(state), state.index + 1);
}

function commitInput(state: DialogState): DialogState {
  const question = currentQuestion(state);
  if (question === undefined) {
    return state;
  }
  const text = (state.input ?? '').trim();
  const { index } = state;
  const keepsSelection = question.multiSelect === true || text === '';
  const next = setAnswered(
    {
      ...state,
      input: undefined,
      other: replaceAt(state.other, index, text),
      selected: keepsSelection ? state.selected : replaceAt(state.selected, index, []),
    },
    index,
  );
  return keepsSelection ? next : goTo(next, index + 1);
}

function cancel(state: DialogState): DialogState {
  return { ...state, outcome: 'cancelled' };
}

function ignore(state: DialogState): DialogState {
  return state;
}

function submitOrJump(state: DialogState): DialogState {
  const missing = firstUnanswered(state);
  return missing === -1 ? { ...state, outcome: 'submitted' } : goTo(state, missing);
}

function backward(state: DialogState): DialogState {
  return goTo(state, state.index - 1);
}

function forward(state: DialogState): DialogState {
  return goTo(state, state.index + 1);
}

const INPUT_KEYS: Readonly<Record<KeyName, Handler>> = {
  up: ignore,
  down: ignore,
  left: ignore,
  right: ignore,
  tab: ignore,
  'shift-tab': ignore,
  space: (state) => ({ ...state, input: `${state.input ?? ''} ` }),
  backspace: (state) => ({ ...state, input: (state.input ?? '').slice(0, -1) }),
  enter: commitInput,
  escape: (state) => ({ ...state, input: undefined }),
};

const REVIEW_KEYS: Readonly<Record<KeyName, Handler>> = {
  up: ignore,
  down: ignore,
  right: ignore,
  tab: ignore,
  space: ignore,
  backspace: ignore,
  enter: submitOrJump,
  left: (state) => goTo(state, state.questions.length - 1),
  'shift-tab': (state) => goTo(state, state.questions.length - 1),
  escape: cancel,
};

const QUESTION_KEYS: Readonly<Record<KeyName, Handler>> = {
  backspace: ignore,
  up: (state) => move(state, -1),
  down: (state) => move(state, 1),
  space: (state) => (onOtherRow(state) ? openInput(state) : select(state)),
  enter: confirm,
  left: backward,
  'shift-tab': backward,
  right: forward,
  tab: forward,
  escape: cancel,
};

function keysFor(state: DialogState): Readonly<Record<KeyName, Handler>> {
  if (isEditing(state)) {
    return INPUT_KEYS;
  }
  return isReview(state) ? REVIEW_KEYS : QUESTION_KEYS;
}

/** Pure: returns a new state and never mutates the old one. */
export function reduce(state: DialogState, key: Key): DialogState {
  if (state.outcome !== undefined) {
    return state;
  }
  if (key.kind === 'char') {
    return isEditing(state) ? { ...state, input: (state.input ?? '') + key.text } : state;
  }
  return keysFor(state)[key.kind](state);
}

/** One entry per question, in question order; multi-select labels follow option order. */
export function toAnswers(state: DialogState): AnswerDetail[] {
  return state.questions.map((question, index): AnswerDetail => {
    const selected = (state.selected[index] ?? [])
      .toSorted(ascending)
      .map((at) => question.options[at]?.label ?? '');
    const other = state.other[index] ?? '';
    return other === ''
      ? { header: question.header, selected, source: 'user' }
      : { header: question.header, selected, other, source: 'user' };
  });
}
