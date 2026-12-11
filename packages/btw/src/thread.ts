import type { convertToLlm } from '@earendil-works/pi-coding-agent';

export const ENTRY = 'btw-entry';
export const RESET = 'btw-reset';

const TOOL_RESULT_CHARS = 2000;
const TRANSCRIPT_CHARS = 120_000;
const SEPARATOR = '\n\n';

export const SYSTEM_PROMPT = `You answer a side question about a conversation between a user and a coding agent. The conversation is in the first message as a transcript; the side questions and answers asked before this one follow it. You have no tools and cannot change any file, so answer from the transcript and your own knowledge. Answer briefly and directly, and do not carry on the main task.`;

export const SUMMARY_PROMPT = `Summarise the side questions and answers above for the main conversation: the facts, decisions and open points, in plain text under a few short bullets.`;

export interface ThreadTurn {
  question: string;
  answer: string;
  model: string;
}

export interface BranchEntry {
  type: string;
  customType?: string;
  data?: unknown;
}

export type Message = ReturnType<typeof convertToLlm>[number];
type AssistantMessage = Extract<Message, { role: 'assistant' }>;
type UserContent = Extract<Message, { role: 'user' }>['content'];

export interface Model {
  api: AssistantMessage['api'];
  provider: AssistantMessage['provider'];
  id: string;
}

function isTurn(data: unknown): data is ThreadTurn {
  return (
    typeof data === 'object' &&
    data !== null &&
    'question' in data &&
    typeof data.question === 'string' &&
    'answer' in data &&
    typeof data.answer === 'string' &&
    'model' in data &&
    typeof data.model === 'string'
  );
}

export function threadOf(
  branch: ReadonlyArray<BranchEntry>,
): Array<ThreadTurn> {
  const start =
    branch.findLastIndex(
      (entry) => entry.type === 'custom' && entry.customType === RESET,
    ) + 1;
  return branch
    .slice(start)
    .flatMap((entry) =>
      entry.type === 'custom' &&
      entry.customType === ENTRY &&
      isTurn(entry.data)
        ? [entry.data]
        : [],
    );
}

function contentText(content: UserContent): string {
  return typeof content === 'string'
    ? content
    : content
        .map((part) => (part.type === 'text' ? part.text : '[image]'))
        .join('\n');
}

function capped(text: string): string {
  return text.length <= TOOL_RESULT_CHARS
    ? text
    : `${text.slice(0, TOOL_RESULT_CHARS)}…`;
}

function cut(text: string, length: number): string {
  return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

function messageText(message: Message): string {
  switch (message.role) {
    case 'user':
      return `User: ${contentText(message.content)}`;
    case 'assistant': {
      const text = message.content
        .flatMap((part) => (part.type === 'text' ? [part.text] : []))
        .join('\n');
      const calls = message.content.flatMap((part) =>
        part.type === 'toolCall'
          ? [`Tool call ${part.name}: ${JSON.stringify(part.arguments)}`]
          : [],
      );
      return [...(text === '' ? [] : [`Assistant: ${text}`]), ...calls].join(
        '\n',
      );
    }
    case 'toolResult':
      return `Tool result ${message.toolName}: ${capped(contentText(message.content))}`;
    case 'system':
      return '';
  }
}

function fit(chunks: ReadonlyArray<string>, budget: number): Array<string> {
  const kept: Array<string> = [];
  let remaining = budget;
  for (const chunk of chunks.toReversed()) {
    const room = kept.length === 0 ? remaining : remaining - SEPARATOR.length;
    if (chunk.length <= room) {
      kept.unshift(chunk);
      remaining = room - chunk.length;
      continue;
    }
    if (room > 0) {
      kept.unshift(cut(chunk, room));
    }
    break;
  }
  return kept;
}

export function transcript(messages: ReadonlyArray<Message>): string {
  const chunks = messages.flatMap((message) => {
    const text = messageText(message);
    return text === '' ? [] : [text];
  });
  return fit(chunks, TRANSCRIPT_CHARS).join(SEPARATOR);
}

const EMPTY_USAGE: AssistantMessage['usage'] = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function userMessage(text: string): Message {
  return { role: 'user', content: text, timestamp: Date.now() };
}

function answerMessage(text: string, model: Model): Message {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: EMPTY_USAGE,
    stopReason: 'stop',
    timestamp: Date.now(),
  };
}

export function requestMessages(
  transcriptText: string,
  thread: ReadonlyArray<ThreadTurn>,
  question: string,
  model: Model,
): Array<Message> {
  return [
    userMessage(`<conversation>\n${transcriptText}\n</conversation>`),
    ...thread.flatMap((turn) => [
      userMessage(turn.question),
      answerMessage(turn.answer, model),
    ]),
    userMessage(question),
  ];
}
