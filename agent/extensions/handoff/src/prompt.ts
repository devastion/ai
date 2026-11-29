export type UserMessageParts = {
  readonly focus: string;
  readonly filesRead: readonly string[];
  readonly filesModified: readonly string[];
  readonly conversation: string;
};

const DEFAULT_FOCUS = 'Continue the current work.';

export function buildUserMessage(parts: UserMessageParts): string {
  const focus = parts.focus.trim() === '' ? DEFAULT_FOCUS : parts.focus.trim();
  return [
    `<focus>${focus}</focus>`,
    `<files_read>${parts.filesRead.join('\n')}</files_read>`,
    `<files_modified>${parts.filesModified.join('\n')}</files_modified>`,
    '<conversation>',
    parts.conversation,
    '</conversation>',
  ].join('\n');
}

export function buildSeed(brief: string): string {
  return `Continue from this handoff. Read the files it lists before changing anything.\n\n<handoff>\n${brief}\n</handoff>`;
}

/** The text inside the first `<handoff>` block, or the whole reply when there is none. */
export function extractBrief(reply: string): string {
  const match = /<handoff>(?<inner>[\s\S]*?)<\/handoff>/u.exec(reply);
  return (match?.groups?.['inner'] ?? reply).trim();
}
