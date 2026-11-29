/* oxlint-disable typescript/prefer-readonly-parameter-types -- pi's UI handles and abort signals are mutable platform types */
import type { AnswerDetail, Collected, Option, Question } from './types.ts';

/**
 * Resolved VERIFY: pi has no native multi-select, so multi-select questions repeat `select` with
 * a `Done` entry. `select` and `input` emit ui_prompt_start/end with `blockedKind`.
 */
type DialogOpts = { signal?: AbortSignal; timeout?: number; blockedKind?: 'question' };

export type FallbackUi = {
  readonly select: (
    title: string,
    options: string[],
    opts?: DialogOpts,
  ) => Promise<string | undefined>;
  readonly input: (
    title: string,
    placeholder?: string,
    opts?: DialogOpts,
  ) => Promise<string | undefined>;
};

export type FallbackOptions = {
  readonly signal: AbortSignal | undefined;
  /** 0 disables. Applies to the whole set of questions, not to each dialog. */
  readonly timeoutMs: number;
  readonly context: string | undefined;
};

export const OTHER_LABEL = 'Other…';
export const DONE_LABEL = 'Done';

type Dialogs = {
  readonly ui: FallbackUi;
  readonly options: FallbackOptions;
  readonly deadline: number | undefined;
};

type Ask = { readonly dialogs: Dialogs; readonly question: Question; readonly title: string };
type Picked = { readonly answer: AnswerDetail } | undefined;
type Selection = { readonly chosen: ReadonlySet<string>; readonly other: string };

function dialogOptions(dialogs: Dialogs): DialogOpts {
  const remaining =
    dialogs.deadline === undefined ? undefined : Math.max(dialogs.deadline - Date.now(), 1);
  return {
    blockedKind: 'question',
    ...(dialogs.options.signal === undefined ? {} : { signal: dialogs.options.signal }),
    ...(remaining === undefined ? {} : { timeout: remaining }),
  };
}

function display(option: Option): string {
  const recommended = option.recommended === true ? ' (Recommended)' : '';
  const description = option.description === undefined ? '' : ` — ${option.description}`;
  return `${option.label}${recommended}${description}`;
}

function titleFor(question: Question, index: number, context: string | undefined): string {
  const head = index === 0 && context !== undefined && context !== '' ? `${context}\n` : '';
  return `${head}${question.header}: ${question.question}`;
}

async function askOther(dialogs: Dialogs): Promise<string | undefined> {
  const text = await dialogs.ui.input('Your answer', undefined, dialogOptions(dialogs));
  return text?.trim();
}

function otherAnswer(question: Question, other: string): Picked {
  return { answer: { header: question.header, selected: [], other, source: 'user' } };
}

async function askSingleOther(ask: Ask): Promise<Picked> {
  const text = await askOther(ask.dialogs);
  if (text === undefined) {
    return undefined;
  }
  // An empty answer asks again rather than recording nothing.
  // oxlint-disable-next-line no-use-before-define -- askSingle and askSingleOther recurse into each other
  return text === '' ? askSingle(ask) : otherAnswer(ask.question, text);
}

async function askSingle(ask: Ask): Promise<Picked> {
  const { dialogs, question } = ask;
  const labels = question.options.map((option) => display(option));
  const rows = question.allowOther === false ? labels : [...labels, OTHER_LABEL];
  const choice = await dialogs.ui.select(ask.title, rows, dialogOptions(dialogs));
  if (choice === undefined) {
    return undefined;
  }
  if (choice === OTHER_LABEL) {
    return askSingleOther(ask);
  }
  const picked = question.options[labels.indexOf(choice)];
  return picked === undefined
    ? askSingle(ask)
    : { answer: { header: question.header, selected: [picked.label], source: 'user' } };
}

function multiRows(question: Question, current: Selection): string[] {
  const rows = question.options.map(
    (option) => `${current.chosen.has(option.label) ? '[x]' : '[ ]'} ${display(option)}`,
  );
  if (question.allowOther !== false) {
    rows.push(current.other === '' ? OTHER_LABEL : `${OTHER_LABEL}: ${current.other}`);
  }
  return [...rows, DONE_LABEL];
}

async function applyChoice(
  ask: Ask,
  index: number,
  current: Selection,
): Promise<Selection | undefined> {
  const option = ask.question.options[index];
  if (option === undefined) {
    const text = await askOther(ask.dialogs);
    return text === undefined ? undefined : { ...current, other: text };
  }
  const chosen = new Set(current.chosen);
  if (!chosen.delete(option.label)) {
    chosen.add(option.label);
  }
  return { ...current, chosen };
}

function multiAnswer(question: Question, current: Selection): Picked {
  const selected = question.options
    .map((option) => option.label)
    .filter((label) => current.chosen.has(label));
  const base = { header: question.header, selected, source: 'user' } as const;
  return { answer: current.other === '' ? base : { ...base, other: current.other } };
}

async function askMulti(ask: Ask, current: Selection): Promise<Picked> {
  const rows = multiRows(ask.question, current);
  const choice = await ask.dialogs.ui.select(ask.title, rows, dialogOptions(ask.dialogs));
  if (choice === undefined) {
    return undefined;
  }
  if (choice === DONE_LABEL) {
    // Done with nothing chosen asks again.
    return current.chosen.size > 0 || current.other !== ''
      ? multiAnswer(ask.question, current)
      : askMulti(ask, current);
  }
  const next = await applyChoice(ask, rows.indexOf(choice), current);
  return next === undefined ? undefined : askMulti(ask, next);
}

async function askFrom(
  dialogs: Dialogs,
  questions: readonly Question[],
  answers: readonly AnswerDetail[],
): Promise<readonly AnswerDetail[] | undefined> {
  const question = questions[answers.length];
  if (question === undefined) {
    return answers;
  }
  const ask = {
    dialogs,
    question,
    title: titleFor(question, answers.length, dialogs.options.context),
  };
  const picked =
    question.multiSelect === true
      ? await askMulti(ask, { chosen: new Set(), other: '' })
      : await askSingle(ask);
  return picked === undefined
    ? undefined
    : askFrom(dialogs, questions, [...answers, picked.answer]);
}

function expired(dialogs: Dialogs): boolean {
  return (
    dialogs.deadline !== undefined &&
    Date.now() >= dialogs.deadline &&
    dialogs.options.signal?.aborted !== true
  );
}

/**
 * Asks each question in turn with `select`/`input`. Any dismissed dialog ends the run:
 * `timeout` when the deadline passed, otherwise `cancelled`.
 */
export async function askFallback(
  ui: FallbackUi,
  questions: readonly Question[],
  options: FallbackOptions,
): Promise<Collected> {
  const deadline = options.timeoutMs > 0 ? Date.now() + options.timeoutMs : undefined;
  const dialogs: Dialogs = { ui, options, deadline };
  const answers = await askFrom(dialogs, questions, []);
  if (answers !== undefined) {
    return { status: 'answered', answers };
  }
  return { status: expired(dialogs) ? 'timeout' : 'cancelled' };
}
