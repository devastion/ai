const MIN_FENCE = 3;

function longestRun(text: string, char: string): number {
  let longest = 0;
  let current = 0;
  for (const c of text) {
    current = c === char ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

export function code(text: string): string {
  const ticks = '`'.repeat(longestRun(text, '`') + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

export function bold(text: string): string {
  return `**${text}**`;
}

export function italic(text: string): string {
  return `*${text}*`;
}

export function link(text: string, href: string): string {
  return `[${text}](${href})`;
}

export function escapeText(value: string): string {
  return value.replaceAll(/[\\`*_\{\}\[\]<>#\|]/gv, String.raw`\$&`);
}

export function fence(body: string, lang = ''): string {
  const ticks = '`'.repeat(Math.max(MIN_FENCE, longestRun(body, '`') + 1));
  return `${ticks}${lang}\n${body}\n${ticks}`;
}
