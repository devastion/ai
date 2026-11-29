import type { SessionEntry } from '@earendil-works/pi-coding-agent';

export type AgentMessage = Extract<SessionEntry, { type: 'message' }>['message'];

export type HandoffInput = {
  readonly conversation: string;
  readonly filesRead: readonly string[];
  readonly filesModified: readonly string[];
  readonly assistantMessages: number;
};

export type InputOptions = {
  readonly serialize: (message: AgentMessage) => string;
  readonly maxInputTokens: number;
};

type Item = { readonly text: string; readonly pinned: boolean };

const CHARS_PER_TOKEN = 4;
const SEPARATOR_CHARS = 2;
const READ_TOOLS = new Set(['read']);
const WRITE_TOOLS = new Set(['edit', 'write']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function tagged(summary: string, tag: string): string[] {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'u').exec(summary);
  return (match?.[1] ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function toolPaths(message: AgentMessage): Array<{ name: string; path: string }> {
  if (message.role !== 'assistant') {
    return [];
  }
  const found: Array<{ name: string; path: string }> = [];
  for (const block of message.content) {
    if (block.type === 'toolCall') {
      const path: unknown = block.arguments['path'];
      if (typeof path === 'string' && path !== '') {
        found.push({ name: block.name, path });
      }
    }
  }
  return found;
}

function unique(items: readonly string[]): string[] {
  return [...new Set(items)];
}

export function collectFiles(entries: readonly SessionEntry[]): {
  filesRead: string[];
  filesModified: string[];
} {
  const read: string[] = [];
  const modified: string[] = [];
  let compaction: SessionEntry | undefined;
  for (const entry of entries) {
    if (entry.type === 'compaction') {
      compaction = entry;
    }
    if (entry.type === 'message') {
      for (const { name, path } of toolPaths(entry.message)) {
        if (READ_TOOLS.has(name)) {
          read.push(path);
        } else if (WRITE_TOOLS.has(name)) {
          modified.push(path);
        }
      }
    }
  }
  if (compaction?.type === 'compaction') {
    const details: unknown = compaction.details;
    if (isObject(details)) {
      read.push(...strings(details['readFiles']));
      modified.push(...strings(details['modifiedFiles']));
    }
    read.push(...tagged(compaction.summary, 'read-files'));
    modified.push(...tagged(compaction.summary, 'modified-files'));
  }
  const filesModified = unique(modified);
  const changed = new Set(filesModified);
  const filesRead = unique(read).filter((path) => !changed.has(path));
  return { filesRead, filesModified };
}

function toItems(entries: readonly SessionEntry[], serialize: InputOptions['serialize']): Item[] {
  const latestCompaction = entries.findLastIndex((entry) => entry.type === 'compaction');
  const firstUser = entries.findIndex(
    (entry) => entry.type === 'message' && entry.message.role === 'user',
  );
  const items: Item[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.type === 'message') {
      items.push({ text: serialize(entry.message), pinned: index === firstUser });
    } else if (entry.type === 'compaction') {
      items.push({
        text: `[Summary of earlier conversation]\n${entry.summary}`,
        pinned: index === latestCompaction,
      });
    }
  }
  return items;
}

function omitted(count: number): string {
  return `[… ${String(count)} earlier messages omitted …]`;
}

function cost(item: Item): number {
  return item.text.length + SEPARATOR_CHARS;
}

function trim(items: readonly Item[], maxChars: number): string {
  const keep = new Set<number>();
  let used = 0;
  for (const [index, item] of items.entries()) {
    if (item.pinned) {
      keep.add(index);
      used += cost(item);
    }
  }
  const newestFirst = [...items.entries()].filter(([index]) => !keep.has(index)).toReversed();
  for (const [index, item] of newestFirst) {
    if (used + cost(item) > maxChars) {
      break;
    }
    keep.add(index);
    used += cost(item);
  }
  const parts: string[] = [];
  let gap = 0;
  for (const [index, item] of items.entries()) {
    if (keep.has(index)) {
      if (gap > 0) {
        parts.push(omitted(gap));
        gap = 0;
      }
      parts.push(item.text);
    } else {
      gap += 1;
    }
  }
  return parts.join('\n\n');
}

export function buildInput(entries: readonly SessionEntry[], options: InputOptions): HandoffInput {
  const items = toItems(entries, options.serialize);
  const total = items.reduce((sum, item) => sum + cost(item), 0);
  const conversation =
    total / CHARS_PER_TOKEN > options.maxInputTokens
      ? trim(items, options.maxInputTokens * CHARS_PER_TOKEN)
      : items.map((item) => item.text).join('\n\n');
  const assistantMessages = entries.filter(
    (entry) => entry.type === 'message' && entry.message.role === 'assistant',
  ).length;
  return { conversation, assistantMessages, ...collectFiles(entries) };
}
