import { isRecord } from '@devastion/pi-lib';
import type { JsonValue } from '@earendil-works/pi-ai';
import type {
  ContextEvent,
  ContextEventResult,
  ToolCallEvent,
  ToolCallEventResult,
  ToolResultEvent,
  ToolResultEventResult,
} from '@earendil-works/pi-coding-agent';

import { mergeCounts, replace } from './redact.ts';
import type { Matcher } from './redact.ts';
import type { State } from './state.ts';

export const BLOCK_REASON =
  "The content contains redaction placeholders. Don't write them into files; ask the user to fill in the real value, or reference the environment variable instead.";

const PLACEHOLDER_MARK = '[REDACTED:';

/** Where redaction counts go: the session counts, or a scratch map that is thrown away. */
type Sink = { readonly matcher: Matcher; readonly counts: Map<string, number> };

type Redacted<T> = { readonly value: T; readonly changed: boolean };

function redactString(sink: Sink, text: string): Redacted<string> {
  const result = replace(text, sink.matcher);
  mergeCounts(sink.counts, result.counts);
  return { value: result.text, changed: result.text !== text };
}

/** Redacts every string in a JSON-like value (for `structuredContent`). */
function redactDeep(sink: Sink, value: JsonValue): Redacted<JsonValue> {
  if (typeof value === 'string') {
    return redactString(sink, value);
  }
  if (Array.isArray(value)) {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- `Array.isArray` widens a `JsonValue` array to `any[]`; the elements are `JsonValue`
    const items: JsonValue[] = value;
    const mapped = items.map((item) => redactDeep(sink, item));
    return { value: mapped.map((m) => m.value), changed: mapped.some((m) => m.changed) };
  }
  if (typeof value === 'object' && value !== null) {
    let changed = false;
    const out: Record<string, JsonValue> = {};
    for (const [key, item] of Object.entries(value)) {
      const result = redactDeep(sink, item);
      out[key] = result.value;
      changed ||= result.changed;
    }
    return { value: out, changed };
  }
  return { value, changed: false };
}

type Block = { readonly type: string; readonly text?: string };

/** Redacts the text blocks; other blocks (images) pass through. */
function redactBlocks<T extends Block>(sink: Sink, content: readonly T[]): Redacted<T[]> {
  let changed = false;
  const out = content.map((block): T => {
    if (block.type !== 'text' || typeof block.text !== 'string') {
      return block;
    }
    const result = redactString(sink, block.text);
    if (!result.changed) {
      return block;
    }
    changed = true;
    return { ...block, text: result.value };
  });
  return { value: out, changed };
}

export function writtenTexts(input: Readonly<Record<string, unknown>>): string[] {
  const texts: string[] = [];
  for (const key of ['content', 'newText']) {
    const value = input[key];
    if (typeof value === 'string') {
      texts.push(value);
    }
  }
  const { edits } = input;
  if (Array.isArray(edits)) {
    const list: unknown[] = edits;
    for (const edit of list) {
      const newText = isRecord(edit) ? edit['newText'] : undefined;
      if (typeof newText === 'string') {
        texts.push(newText);
      }
    }
  }
  return texts;
}

function sameCounts(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  return a.size === b.size && [...a].every(([kind, n]) => b.get(kind) === n);
}

export function onToolResult(
  state: State,
  event: ToolResultEvent,
): ToolResultEventResult | undefined {
  if (!state.config.enabled) {
    return undefined;
  }
  const contentCounts = new Map<string, number>();
  const structuredCounts = new Map<string, number>();
  const content = redactBlocks({ matcher: state.matcher, counts: contentCounts }, event.content);
  const structured =
    event.structuredContent === undefined
      ? undefined
      : redactDeep({ matcher: state.matcher, counts: structuredCounts }, event.structuredContent);
  mergeCounts(state.counts, contentCounts);
  // `structuredContent` often mirrors `content`: count the same secret once.
  if (!sameCounts(contentCounts, structuredCounts)) {
    mergeCounts(state.counts, structuredCounts);
  }
  if (!content.changed && structured?.changed !== true) {
    return undefined;
  }
  // Replacing `content` drops `structuredContent` unless it is returned too.
  return structured === undefined
    ? { content: content.value }
    : { content: content.value, structuredContent: structured.value };
}

/** Covers results saved before redaction existed. It does not count: it runs on every model call. */
export function onContext(state: State, event: ContextEvent): ContextEventResult | undefined {
  if (!state.config.enabled) {
    return undefined;
  }
  const sink: Sink = { matcher: state.matcher, counts: new Map() };
  const results = event.messages.map((message) => {
    if (message.role !== 'toolResult') {
      return { message, changed: false };
    }
    const content = redactBlocks(sink, message.content);
    return content.changed
      ? { message: { ...message, content: content.value }, changed: true }
      : { message, changed: false };
  });
  return results.some((result) => result.changed)
    ? { messages: results.map((result) => result.message) }
    : undefined;
}

export function onToolCall(state: State, event: ToolCallEvent): ToolCallEventResult | undefined {
  if (!state.config.enabled || (event.toolName !== 'write' && event.toolName !== 'edit')) {
    return undefined;
  }
  if (writtenTexts(event.input).some((text) => text.includes(PLACEHOLDER_MARK))) {
    return { block: true, reason: BLOCK_REASON };
  }
  return undefined;
}
