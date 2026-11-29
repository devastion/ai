import { isRecord } from '@devastion/pi-lib';

import { scanFences } from './fences.ts';

export type NumberedBlock = {
  readonly number: number;
  readonly lang: string;
  readonly code: string;
};

export type Numbering = {
  readonly blocks: readonly NumberedBlock[];
  /** Trimmed part text to the number of the part's first block. First occurrence wins. */
  readonly firstByText: ReadonlyMap<string, number>;
  /** Session entry id to the same map, limited to that message's parts. */
  readonly firstByMessage: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** Pending texts that the branch does not contain yet. */
  readonly unsaved: readonly string[];
};

/** Trimmed, non-blank `text` parts of an assistant message; empty for anything else. */
export function assistantTexts(message: unknown): string[] {
  if (!isRecord(message) || message['role'] !== 'assistant' || !Array.isArray(message['content'])) {
    return [];
  }
  const texts: string[] = [];
  for (const part of message['content'] as unknown[]) {
    if (isRecord(part) && part['type'] === 'text' && typeof part['text'] === 'string') {
      const text = part['text'].trim();
      if (text !== '') {
        texts.push(text);
      }
    }
  }
  return texts;
}

type Source = { readonly id: string | undefined; readonly texts: readonly string[] };

function branchSources(entries: readonly unknown[]): Source[] {
  const sources: Source[] = [];
  for (const entry of entries) {
    if (isRecord(entry) && entry['type'] === 'message') {
      const { id } = entry;
      sources.push({
        id: typeof id === 'string' ? id : undefined,
        texts: assistantTexts(entry['message']),
      });
    }
  }
  return sources;
}

type Index = {
  readonly blocks: NumberedBlock[];
  readonly firstByText: Map<string, number>;
  readonly firstByMessage: Map<string, Map<string, number>>;
};

function remember(map: Map<string, number>, text: string, first: number): void {
  if (!map.has(text)) {
    map.set(text, first);
  }
}

function addText(index: Index, id: string | undefined, text: string): void {
  const fences = scanFences(text);
  if (fences.length === 0) {
    return;
  }
  const first = index.blocks.length + 1;
  remember(index.firstByText, text, first);
  if (id !== undefined) {
    const perMessage = index.firstByMessage.get(id) ?? new Map<string, number>();
    remember(perMessage, text, first);
    index.firstByMessage.set(id, perMessage);
  }
  for (const fence of fences) {
    index.blocks.push({ number: index.blocks.length + 1, lang: fence.lang, code: fence.code });
  }
}

/** Numbers every fenced block in the assistant text parts, then in `pending` texts not yet saved. */
export function numberBranch(entries: readonly unknown[], pending: readonly string[]): Numbering {
  const sources = branchSources(entries);
  const saved = new Set(sources.flatMap((source) => source.texts));
  const unsaved = pending.filter((text) => !saved.has(text));
  const index: Index = { blocks: [], firstByText: new Map(), firstByMessage: new Map() };
  const unsavedSources = unsaved.map((text): Source => ({ id: undefined, texts: [text] }));
  for (const source of [...sources, ...unsavedSources]) {
    for (const text of source.texts) {
      addText(index, source.id, text);
    }
  }
  return { ...index, unsaved };
}
