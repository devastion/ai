import type { convertToLlm } from '@earendil-works/pi-coding-agent';
import type { ContextEvent } from '@earendil-works/pi-coding-agent';
import type { JsonObject, JsonValue } from '@devastion/config';
import type { Redact } from '@devastion/redact/matcher';

export type LlmMessage = ReturnType<typeof convertToLlm>[number];

type LlmContent = Exclude<LlmMessage['content'], string>[number];

type ToolResultContent = Extract<LlmMessage, { role: 'toolResult' }>['content'];

type AgentMessage = ContextEvent['messages'][number];

export interface ContentOptions {
  redact: () => Redact;
  maxLength: number;
}

export function cap(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}…[truncated ${text.length - maxLength} chars]`;
}

function clean(text: string, options: ContentOptions): string {
  return cap(options.redact()(text), options.maxLength);
}

function textPart(text: string, options: ContentOptions): JsonObject {
  return { type: 'text', content: clean(text, options) };
}

function cleanEntries(
  entries: ReadonlyArray<[string, unknown]>,
  options: ContentOptions,
): JsonObject {
  return Object.fromEntries(
    entries.map(([key, value]) => [key, cleanValue(value, options)]),
  );
}

function cleanValue(value: unknown, options: ContentOptions): JsonValue {
  if (typeof value === 'string') {
    return clean(value, options);
  }
  if (Array.isArray(value)) {
    return value.map((item) => cleanValue(item, options));
  }
  if (typeof value === 'object' && value !== null) {
    return cleanEntries(Object.entries(value), options);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return null;
}

export function cleanArguments(
  args: unknown,
  options: ContentOptions,
): JsonObject {
  return typeof args === 'object' && args !== null
    ? cleanEntries(Object.entries(args), options)
    : {};
}

function imageText(mimeType: string): string {
  return `[image ${mimeType}]`;
}

function partsOf(
  content: LlmMessage['content'],
  options: ContentOptions,
): Array<JsonObject> {
  if (typeof content === 'string') {
    return [textPart(content, options)];
  }
  return content.flatMap((part: LlmContent): Array<JsonObject> => {
    switch (part.type) {
      case 'text': {
        return [textPart(part.text, options)];
      }
      case 'image': {
        return [{ type: 'text', content: imageText(part.mimeType) }];
      }
      case 'toolCall': {
        return [
          {
            type: 'tool_call',
            id: part.id,
            name: part.name,
            arguments: cleanArguments(part.arguments, options),
          },
        ];
      }
      default: {
        return [];
      }
    }
  });
}

export function resultText(
  content: ToolResultContent,
  options: ContentOptions,
): string {
  return content
    .map((part) =>
      part.type === 'text'
        ? clean(part.text, options)
        : imageText(part.mimeType),
    )
    .join('\n');
}

function isToolResultContent(value: unknown): value is ToolResultContent {
  return (
    Array.isArray(value) &&
    value.every(
      (part: unknown) =>
        typeof part === 'object' &&
        part !== null &&
        'type' in part &&
        (part.type === 'image' ||
          (part.type === 'text' &&
            'text' in part &&
            typeof part.text === 'string')),
    )
  );
}

export function toolResultText(
  result: unknown,
  options: ContentOptions,
): string | undefined {
  if (
    typeof result !== 'object' ||
    result === null ||
    !('content' in result) ||
    !isToolResultContent(result.content)
  ) {
    return undefined;
  }
  return resultText(result.content, options);
}

export function toMessages(
  messages: ReadonlyArray<LlmMessage>,
  options: ContentOptions,
): Array<JsonObject> {
  return messages.map((message) => {
    if (message.role === 'toolResult') {
      return {
        role: 'tool',
        parts: [
          {
            type: 'tool_call_response',
            id: message.toolCallId,
            response: resultText(message.content, options),
          },
        ],
      };
    }
    return {
      role: message.role,
      parts: partsOf(message.content, options),
    };
  });
}

export function systemInstructions(
  prompt: string,
  options: ContentOptions,
): Array<JsonObject> {
  return [textPart(prompt, options)];
}

function markerOf(message: AgentMessage | undefined): string | undefined {
  return message === undefined
    ? undefined
    : `${message.role}:${message.timestamp}`;
}

export interface InputDelta {
  messages: Array<AgentMessage>;
  scope: 'full' | 'since_previous';
  compacted: boolean;
}

export class InputTracker {
  private seen = 0;
  private marker: string | undefined;
  private resumable = false;
  private compacted = false;

  next(messages: ReadonlyArray<AgentMessage>): InputDelta {
    const previous = this.seen;
    const continues =
      this.resumable &&
      messages.length >= previous &&
      (this.marker === undefined ||
        markerOf(messages.at(previous - 1)) === this.marker);
    const compacted = this.compacted;
    this.compacted = false;
    this.seen = messages.length;
    this.marker = markerOf(messages.at(-1));
    this.resumable = true;
    return {
      messages: continues ? messages.slice(previous) : [...messages],
      scope: continues ? 'since_previous' : 'full',
      compacted,
    };
  }

  recordOutput(): void {
    this.seen += 1;
    this.marker = undefined;
  }

  reset(compacted: boolean): void {
    this.resumable = false;
    this.compacted = compacted;
  }
}
