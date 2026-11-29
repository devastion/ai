import { isRecord } from '@devastion/pi-lib';

export const SHOWN_ENTRY = 'scoped-rules:shown';

const MARKER = /<rules file="(?<file>[^"]+)"/gu;

function markers(text: string): string[] {
  return [...text.matchAll(MARKER)].flatMap((match) =>
    match.groups?.['file'] === undefined ? [] : [match.groups['file']],
  );
}

function textOf(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map((part: unknown) =>
      isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '',
    )
    .join('\n');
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
    return message['role'] === 'toolResult' ? markers(textOf(message['content'])) : [];
  }
  return [];
}

/**
 * The rule files already shown on a branch (root to leaf) after its latest compaction entry
 * (scoped-rules spec §5): from `<rules file="…"` markers in tool results and from the
 * `scoped-rules:shown` entries that record a block reason.
 */
export function rebuildShown(branch: readonly unknown[]): Set<string> {
  const entries = branch.filter((entry): entry is Record<string, unknown> => isRecord(entry));
  const compaction = entries.findLastIndex((entry) => entry['type'] === 'compaction');
  return new Set(entries.slice(compaction + 1).flatMap((entry) => filesOf(entry)));
}
