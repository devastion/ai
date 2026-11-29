import type { Numbering } from './numbering.ts';

const ESCAPE_CODE = 27;
const ESCAPE = String.fromCodePoint(ESCAPE_CODE);
const ANSI = new RegExp(String.raw`${ESCAPE}\[[0-?]*[ -\/]*[@-~]`, 'gv');

export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI, '');
}

/** First block number of a rendered part: by message id when known, else by trimmed text. */
export function lookupFirst(
  numbering: Pick<Numbering, 'firstByText' | 'firstByMessage'>,
  rendered: string,
  messageId: string | undefined,
): number | undefined {
  const text = stripAnsi(rendered).trim();
  const byMessage =
    messageId === undefined ? undefined : numbering.firstByMessage.get(messageId)?.get(text);
  return byMessage ?? numbering.firstByText.get(text);
}
