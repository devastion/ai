// Asking one question through dialogs that work in the terminal and over RPC, and the text the model gets back.

/** The two dialog methods the question needs; Pi's `ctx.ui` provides them. */
export interface QuestionUi {
  select(
    title: string,
    options: Array<string>,
    opts?: { signal?: AbortSignal },
  ): Promise<string | undefined>;
  input(
    title: string,
    placeholder?: string,
    opts?: { signal?: AbortSignal },
  ): Promise<string | undefined>;
}

export interface Question {
  prompt: string;
  options?: Array<string> | undefined;
  multiple?: boolean | undefined;
  allowOther?: boolean | undefined;
}

export type Answer =
  | { answer: string }
  | { answers: Array<string> }
  | { declined: true }
  | { noUser: true };

export interface Reply {
  text: string;
  details: Answer;
}

const OTHER = 'Other (write your own answer)';
const DONE = 'Done';
const OTHER_PROMPT = 'Your answer:';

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

function answered(answer: string, wrote: boolean): Reply {
  return {
    text: `User ${wrote ? 'wrote' : 'selected'}: ${answer}`,
    details: { answer },
  };
}

async function askSingle(
  ui: QuestionUi,
  question: Question,
  options: Array<string>,
  signal: AbortSignal | undefined,
): Promise<Reply> {
  const menu = question.allowOther === false ? options : [...options, OTHER];
  const picked = await ui.select(question.prompt, menu, { signal });
  if (picked === undefined) {
    return declined();
  }
  const option = options[menu.indexOf(picked)];
  if (option !== undefined) {
    return answered(option, false);
  }
  const written = await ui.input(OTHER_PROMPT, undefined, { signal });
  return written === undefined ? declined() : answered(written.trim(), true);
}

async function askMultiple(
  ui: QuestionUi,
  question: Question,
  options: Array<string>,
  signal: AbortSignal | undefined,
): Promise<Reply> {
  const chosen = new Set<number>();
  const written: Array<string> = [];
  for (;;) {
    const labels = options.map(
      (option, index) => `${chosen.has(index) ? '[x]' : '[ ]'} ${option}`,
    );
    const menu = [
      ...labels,
      ...(question.allowOther === false ? [] : [OTHER]),
      DONE,
    ];
    const picked = await ui.select(question.prompt, menu, { signal });
    if (picked === undefined) {
      return declined();
    }
    const index = menu.indexOf(picked);
    if (index < options.length) {
      if (!chosen.delete(index)) {
        chosen.add(index);
      }
    } else if (picked === OTHER) {
      const text = await ui.input(OTHER_PROMPT, undefined, { signal });
      if (text === undefined) {
        return declined();
      }
      if (text.trim() !== '') {
        written.push(text.trim());
      }
    } else {
      break;
    }
  }
  const answers = [
    ...options.filter((_option, index) => chosen.has(index)),
    ...written,
  ];
  return {
    text:
      answers.length === 0
        ? 'The user selected none of the options.'
        : `User selected:\n${answers.map((a) => `- ${a}`).join('\n')}`,
    details: { answers },
  };
}

/** Asks the question and turns what the user did into the tool result. */
export function ask(
  ui: QuestionUi,
  question: Question,
  signal?: AbortSignal,
): Promise<Reply> {
  // Duplicates would share one menu label, so only the first could be picked.
  const options = [...new Set(question.options ?? [])];
  if (options.length === 0) {
    return askFreeText(ui, question, signal);
  }
  return question.multiple === true
    ? askMultiple(ui, question, options, signal)
    : askSingle(ui, question, options, signal);
}

async function askFreeText(
  ui: QuestionUi,
  question: Question,
  signal: AbortSignal | undefined,
): Promise<Reply> {
  const text = await ui.input(question.prompt, undefined, { signal });
  return text === undefined ? declined() : answered(text.trim(), true);
}
