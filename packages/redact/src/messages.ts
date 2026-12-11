import type {
  ContextWithSystemEvent,
  SessionEntry,
  ToolResultEventResult,
} from '@earendil-works/pi-coding-agent';
import type { Redact } from './secrets.ts';

type AgentMessage = ContextWithSystemEvent['messages'][number];
type JsonValue = Exclude<ToolResultEventResult['structuredContent'], undefined>;

function redactPart<P extends { type: string }>(part: P, redact: Redact): P {
  if (part.type !== 'text' || !('text' in part)) {
    return part;
  }
  const { text } = part;
  if (typeof text !== 'string') {
    return part;
  }
  const next = redact(text);
  return next === text ? part : { ...part, text: next };
}

export function redactParts<P extends { type: string }>(
  parts: Array<P>,
  redact: Redact,
): Array<P> {
  const next = parts.map((part) => redactPart(part, redact));
  return next.some((part, i) => part !== parts[i]) ? next : parts;
}

function redactContent<P extends { type: string }>(
  content: string | Array<P>,
  redact: Redact,
): string | Array<P> {
  return typeof content === 'string'
    ? redact(content)
    : redactParts(content, redact);
}

function isJsonArray(value: JsonValue): value is Array<JsonValue> {
  return Array.isArray(value);
}

export function redactJson(value: JsonValue, redact: Redact): JsonValue {
  if (typeof value === 'string') {
    return redact(value);
  }
  if (isJsonArray(value)) {
    const next = value.map((item) => redactJson(item, redact));
    return next.some((item, i) => item !== value[i]) ? next : value;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const entries = Object.entries(value);
  const next = entries.map(([key, item]): [string, JsonValue] => [
    key,
    redactJson(item, redact),
  ]);
  return next.some(([, item], i) => item !== entries[i]?.[1])
    ? Object.fromEntries(next)
    : value;
}

export function redactMessage(
  message: AgentMessage,
  redact: Redact,
): AgentMessage {
  switch (message.role) {
    case 'user':
    case 'custom': {
      const content = redactContent(message.content, redact);
      return content === message.content ? message : { ...message, content };
    }
    case 'toolResult': {
      const content = redactParts(message.content, redact);
      return content === message.content ? message : { ...message, content };
    }
    case 'assistant': {
      const content = redactParts(message.content, redact);
      return content === message.content ? message : { ...message, content };
    }
    case 'bashExecution': {
      const command = redact(message.command);
      const output = redact(message.output);
      return command === message.command && output === message.output
        ? message
        : { ...message, command, output };
    }
    case 'branchSummary':
    case 'compactionSummary': {
      const summary = redact(message.summary);
      return summary === message.summary ? message : { ...message, summary };
    }
    default:
      return message;
  }
}

export function redactMessages(
  messages: Array<AgentMessage>,
  redact: Redact,
): Array<AgentMessage> | undefined {
  const next = messages.map((message) => redactMessage(message, redact));
  return next.some((message, i) => message !== messages[i]) ? next : undefined;
}

export function redactEntry(entry: SessionEntry, redact: Redact): SessionEntry {
  switch (entry.type) {
    case 'message': {
      const message = redactMessage(entry.message, redact);
      return message === entry.message ? entry : { ...entry, message };
    }
    case 'compaction':
    case 'branch_summary': {
      const summary = redact(entry.summary);
      return summary === entry.summary ? entry : { ...entry, summary };
    }
    case 'custom_message': {
      const content = redactContent(entry.content, redact);
      return content === entry.content ? entry : { ...entry, content };
    }
    default:
      return entry;
  }
}

export function replaceInPlace<T>(
  items: Array<T>,
  redactItem: (item: T) => T,
): void {
  items.forEach((item, i) => {
    items[i] = redactItem(item);
  });
}
