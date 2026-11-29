import { isRecord } from '@devastion/pi-lib';

export const SHOWN_ENTRY = 'scoped-rules:shown';

/** The tools whose results can carry a rules block that this extension wrote. */
const TOOLS = new Set(['read', 'grep', 'find', 'ls', 'edit', 'write']);

const BLOCK_START = /^<rules file="(?<file>[^"\n]+)" applies-to="[^"\n]*">$/gmu;
const REASON_START = 'Project rules apply to ';

function filesIn(block: string): string[] {
  return [...block.matchAll(BLOCK_START)].flatMap((match) =>
    match.groups?.['file'] === undefined ? [] : [match.groups['file']],
  );
}

/**
 * A text part as `formatRules` writes it: a block that starts with `<rules file="` and ends with
 * `</rules>` (appended to a result), or a block reason (`Project rules apply to … retry:`
 * followed by blocks).
 */
function isOurs(text: string): boolean {
  return (
    text.endsWith('</rules>') && (text.startsWith('<rules file="') || text.startsWith(REASON_START))
  );
}

function partsOf(content: unknown): string[] {
  if (typeof content === 'string') {
    return [content];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  return content.flatMap((part: unknown) =>
    isRecord(part) && typeof part['text'] === 'string' ? [part['text']] : [],
  );
}

function filesOf(entry: Record<string, unknown>): string[] {
  if (entry['type'] === 'custom' && entry['customType'] === SHOWN_ENTRY) {
    const { data } = entry;
    const files = isRecord(data) ? data['files'] : undefined;
    return Array.isArray(files)
      ? files.filter((file: unknown): file is string => typeof file === 'string')
      : [];
  }
  if (entry['type'] === 'message' && isRecord(entry['message'])) {
    const { message } = entry;
    // Only results of our own tools: a `bash` result can echo any text, such as a fake marker.
    if (
      message['role'] !== 'toolResult' ||
      typeof message['toolName'] !== 'string' ||
      !TOOLS.has(message['toolName'])
    ) {
      return [];
    }
    return partsOf(message['content']).flatMap((text) => (isOurs(text) ? filesIn(text) : []));
  }
  return [];
}

/**
 * The rule files already shown on a branch (root to leaf) after its latest compaction entry
 * (scoped-rules spec §5): from rules blocks in the results of read, grep, find, ls, edit and
 * write, and from the `scoped-rules:shown` entries written when a rule is shown.
 */
export function rebuildShown(branch: readonly unknown[]): Set<string> {
  const entries = branch.filter((entry): entry is Record<string, unknown> => isRecord(entry));
  const compaction = entries.findLastIndex((entry) => entry['type'] === 'compaction');
  return new Set(entries.slice(compaction + 1).flatMap((entry) => filesOf(entry)));
}
