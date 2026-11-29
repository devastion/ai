import type { AnswerDetail, AskUserDetails, Question, Status } from './types.ts';

export type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  details: AskUserDetails;
  structuredContent: AskUserDetails;
};

const MS_PER_MINUTE = 60_000;

const CANCELLED_TEXT =
  'The user dismissed the questions without answering. Do not ask them again this turn. Continue only with reversible work and state the assumptions you make, or stop and summarise what you need.';
const DEFAULTS_TEXT =
  'No user was available; these are your defaults. State them as assumptions in your reply.';
const NO_USER_TEXT =
  'No user is available to answer. Proceed with the most reasonable assumption for each question, state each assumption explicitly, and avoid irreversible actions that depend on them.';

/** Every question answered by its default when it has one, `none` otherwise. */
export function defaultAnswers(questions: readonly Question[]): AnswerDetail[] {
  return questions.map((question): AnswerDetail => {
    const defaults = question.default ?? [];
    return defaults.length > 0
      ? { header: question.header, selected: [...defaults], source: 'default' }
      : { header: question.header, selected: [], source: 'none' };
  });
}

export function noAnswers(questions: readonly Question[]): AnswerDetail[] {
  return questions.map((question): AnswerDetail => ({
    header: question.header,
    selected: [],
    source: 'none',
  }));
}

function answerLine(answer: AnswerDetail): string {
  const parts: string[] = [];
  if (answer.selected.length > 0) {
    parts.push(answer.selected.join(', '));
  }
  if (answer.other !== undefined) {
    parts.push(`other: ${answer.other}`);
  }
  const suffix = answer.source === 'default' ? ' (default)' : '';
  return `${answer.header}: ${parts.join('; ')}${suffix}`;
}

function answeredText(answers: readonly AnswerDetail[]): string {
  return answers.map((answer) => answerLine(answer)).join('\n');
}

function unavailableText(answers: readonly AnswerDetail[]): string {
  const allDefaults = answers.length > 0 && answers.every((answer) => answer.source === 'default');
  return allDefaults ? `${answeredText(answers)}\n${DEFAULTS_TEXT}` : NO_USER_TEXT;
}

function textFor(status: Status, answers: readonly AnswerDetail[], timeoutMs: number): string {
  if (status === 'answered') {
    return answeredText(answers);
  }
  if (status === 'cancelled') {
    return CANCELLED_TEXT;
  }
  if (status === 'timeout') {
    return `No answer within ${String(timeoutMs / MS_PER_MINUTE)} minutes. ${unavailableText(answers)}`;
  }
  return unavailableText(answers);
}

/**
 * `answers` has one entry per question. For `timeout` and `unavailable` pass `defaultAnswers()`,
 * for `cancelled` pass `noAnswers()`. `timeoutMs` only words the timeout text.
 */
// oxlint-disable-next-line max-params -- the signature is fixed by the spec; `timeoutMs` only words the timeout text
export function buildResult(
  status: Status,
  questions: readonly Question[],
  answers: readonly AnswerDetail[],
  ms: number,
  timeoutMs = 0,
): ToolResult {
  const details: AskUserDetails = {
    status,
    questions: questions.map((question) => ({
      header: question.header,
      question: question.question,
    })),
    answers: answers.map((answer) => ({ ...answer, selected: [...answer.selected] })),
    durationMs: ms,
  };
  return {
    content: [{ type: 'text', text: textFor(status, answers, timeoutMs) }],
    details,
    structuredContent: details,
  };
}
