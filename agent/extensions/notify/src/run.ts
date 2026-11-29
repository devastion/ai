import type { SessionEntry } from '@earendil-works/pi-coding-agent';

export type LastAssistant = {
  /** Text blocks of the message, joined with newlines. */
  readonly text: string;
  /** `stopReason` of pi-ai 1.7.0: `stop`, `length`, `toolUse`, `error`, `aborted`, … */
  readonly stopReason: string;
};

/** The last assistant message on the branch, or `undefined` when there is none. */
export function lastAssistant(branch: readonly SessionEntry[]): LastAssistant | undefined {
  const entry = branch.findLast(
    (candidate) => candidate.type === 'message' && candidate.message.role === 'assistant',
  );
  if (entry?.type !== 'message' || entry.message.role !== 'assistant') {
    return undefined;
  }
  const text = entry.message.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter((part) => part !== '')
    .join('\n');
  return { text, stopReason: entry.message.stopReason };
}
