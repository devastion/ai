import type {
  Choice,
  DialogContext,
  Dialogs,
  WizardAnswer,
  WizardStep,
} from '@devastion/ui/dialogs';

export interface Question {
  prompt: string;
  options?: Array<string> | undefined;
  multiple?: boolean | undefined;
  allowOther?: boolean | undefined;
  label?: string | undefined;
}

type Answered = { answer: string } | { answers: Array<string> };

export type Answer =
  | Answered
  | { replies: Array<Answered> }
  | { declined: true }
  | { noUser: true };

export interface Reply {
  text: string;
  details: Answer;
}

export const NO_USER_TEXT =
  'No user available to answer. Proceed on your best assumption and state it in your reply.';
export const DECLINED_TEXT =
  'The user declined to answer. Continue without the answer.';

export function noUserReply(): Reply {
  return { text: NO_USER_TEXT, details: { noUser: true } };
}

function declined(): Reply {
  return { text: DECLINED_TEXT, details: { declined: true } };
}

/** One answer for the model: what the user picked or wrote. */
interface Part {
  text: string;
  details: Answered;
}

function answered(answer: string, wrote: boolean): Part {
  return {
    text: `User ${wrote ? 'wrote' : 'selected'}: ${answer}`,
    details: { answer },
  };
}

function answeredMany(answers: Array<string>): Part {
  return {
    text:
      answers.length === 0
        ? 'The user selected none of the options.'
        : `User selected:\n${answers.map((a) => `- ${a}`).join('\n')}`,
    details: { answers },
  };
}

/** The question's options without duplicates, which would share one menu entry. */
function choices(question: Question): Array<Choice<string>> {
  return [...new Set(question.options ?? [])].map((option) => ({
    value: option,
    label: option,
  }));
}

function step(question: Question, index: number): WizardStep {
  const options = choices(question);
  const title = question.label ?? `Q${index + 1}`;
  if (options.length === 0) {
    return { kind: 'input', title, prompt: question.prompt };
  }
  return {
    kind: question.multiple === true ? 'multiSelect' : 'select',
    title,
    prompt: question.prompt,
    options,
    other: question.allowOther === false ? undefined : {},
  };
}

/** A dialog's answer as the model's text. */
function part(answer: WizardAnswer): Part {
  if ('text' in answer) {
    return answered(answer.text.trim(), true);
  }
  if ('values' in answer) {
    return answeredMany(
      answer.other === undefined
        ? answer.values
        : [...answer.values, answer.other],
    );
  }
  return 'value' in answer
    ? answered(answer.value, false)
    : answered(answer.other, true);
}

async function askOne(
  dialogs: Dialogs,
  ctx: DialogContext,
  question: Question,
  signal: AbortSignal | undefined,
): Promise<WizardAnswer | undefined> {
  const asked = step(question, 0);
  const dialog = { title: question.prompt, signal };
  if (asked.kind === 'input') {
    const text = await dialogs.input(ctx, dialog);
    return text === undefined ? undefined : { text };
  }
  const menu = { ...dialog, options: asked.options, other: asked.other };
  return asked.kind === 'multiSelect'
    ? dialogs.multiSelect(ctx, menu)
    : dialogs.select(ctx, menu);
}

/** Asks the questions, several in one dialog, and turns what the user did into the tool result. */
export async function ask(
  dialogs: Dialogs,
  ctx: DialogContext,
  questions: ReadonlyArray<Question>,
  signal?: AbortSignal,
): Promise<Reply> {
  const [only] = questions;
  if (only !== undefined && questions.length === 1) {
    const answer = await askOne(dialogs, ctx, only, signal);
    return answer === undefined ? declined() : part(answer);
  }
  const answers = await dialogs.wizard(ctx, {
    title: `${questions.length} questions`,
    steps: questions.map(step),
    signal,
  });
  if (answers === undefined) {
    return declined();
  }
  const parts = answers.map(part);
  return {
    text: parts
      .map((p, i) => `${i + 1}. ${questions[i]?.prompt ?? ''}\n${p.text}`)
      .join('\n\n'),
    details: { replies: parts.map((p) => p.details) },
  };
}
