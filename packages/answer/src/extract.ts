export interface Question {
  question: string;
  context?: string | undefined;
  options?: Array<string> | undefined;
}

export interface Answered {
  question: string;
  answer: string;
}

export const EXTRACTION_PROMPT = `You extract the questions that an assistant asks the user in its reply. Return only a JSON object in this shape, with no other text:
{"questions":[{"question":"...","context":"...","options":["..."]}]}

- Include only the questions addressed to the user. Leave out rhetorical questions and questions the assistant answers itself.
- Keep each question in the wording of the reply.
- "context" is optional: the detail the question needs to make sense. Leave it out when none is needed.
- "options" only when the reply lists choices for that question. Leave it out for open questions.
- When the reply asks no questions, return {"questions":[]}.`;

const FENCED_BLOCK = /```(?:json)?\s*([\s\S]*?)```/;
const NO_ANSWER = '(no answer)';

function candidates(text: string): Array<string> {
  const fenced = FENCED_BLOCK.exec(text)?.[1];
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return [
    ...(fenced === undefined ? [] : [fenced]),
    text,
    ...(start === -1 || end < start ? [] : [text.slice(start, end + 1)]),
  ];
}

function nonBlank(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function questionEntries(value: unknown): Array<unknown> | undefined {
  if (typeof value !== 'object' || value === null || !('questions' in value)) {
    return undefined;
  }
  const entries: unknown = value.questions;
  return Array.isArray(entries) ? entries : undefined;
}

function distinctOptions(value: unknown): Array<string> {
  return Array.isArray(value)
    ? [...new Set(value.flatMap((option: unknown) => nonBlank(option) ?? []))]
    : [];
}

function question(entry: unknown): Question | undefined {
  if (typeof entry !== 'object' || entry === null || !('question' in entry)) {
    return undefined;
  }
  const text = nonBlank(entry.question);
  if (text === undefined) {
    return undefined;
  }
  const context = 'context' in entry ? nonBlank(entry.context) : undefined;
  const options = 'options' in entry ? distinctOptions(entry.options) : [];
  return {
    question: text,
    context,
    options: options.length === 0 ? undefined : options,
  };
}

function questionsIn(candidate: string): Array<Question> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return undefined;
  }
  const entries = questionEntries(parsed);
  return entries?.flatMap((entry) => question(entry) ?? []);
}

export function parseQuestions(text: string): Array<Question> | undefined {
  for (const candidate of candidates(text)) {
    const questions = questionsIn(candidate);
    if (questions !== undefined) {
      return questions;
    }
  }
  return undefined;
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

export function answersMessage(pairs: ReadonlyArray<Answered>): string {
  const blocks = pairs.map(
    ({ question, answer }) =>
      `Q: ${oneLine(question)}\nA: ${oneLine(answer) || NO_ANSWER}`,
  );
  return `My answers to your questions:\n\n${blocks.join('\n\n')}`;
}
