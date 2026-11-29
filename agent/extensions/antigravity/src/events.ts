import { isRecord } from '@devastion/pi-lib';
import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  JsonObject,
  Model,
  ToolCall,
} from '@earendil-works/pi-ai';

import { scrubSecrets } from './errors.ts';
import { PROVIDER_ID } from './meta.ts';
import { emptyUsage, mapUsage } from './usage.ts';

export const MALFORMED = `${PROVIDER_ID}: malformed stream event`;
export const UNEXPECTED_END = `${PROVIDER_ID}: stream ended unexpectedly`;

export type ParsedEvent = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

/** Parses one SSE data payload. The observer hook gets the parsed value, so parsing is separate. */
export function parseEvent(raw: string): ParsedEvent {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

const FINISH_MAP: Readonly<Record<string, 'stop' | 'length' | undefined>> = {
  STOP: 'stop',
  MAX_TOKENS: 'length',
};

export type Events = AssistantMessageEvent[];

type Block = { readonly kind: 'text' | 'thinking'; readonly index: number };

function isJsonObject(value: unknown): value is JsonObject {
  // Wire args come from JSON.parse, so a plain object holds only JSON values.
  return isRecord(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function firstCandidate(payload: Record<string, unknown>): unknown {
  const { candidates } = payload;
  return Array.isArray(candidates) ? (candidates as unknown[])[0] : undefined;
}

function partsOf(candidate: Record<string, unknown>): unknown[] {
  const { content } = candidate;
  return isRecord(content) && Array.isArray(content['parts'])
    ? (content['parts'] as unknown[])
    : [];
}

/**
 * Turns Cloud Code Assist events into pi events. Text, thinking and tool-call blocks are always
 * opened and closed in pairs, and exactly one `done` or `error` is emitted. No I/O.
 */
export class Assembler {
  public readonly message: AssistantMessage;
  private open: Block | undefined;
  private signature: string | undefined;
  private toolCalls = 0;
  private finishReason: string | undefined;
  private terminated = false;

  public constructor(model: Model<Api>, now: () => number) {
    this.message = {
      role: 'assistant',
      content: [],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: emptyUsage(),
      stopReason: 'stop',
      timestamp: now(),
    };
  }

  public isTerminated(): boolean {
    return this.terminated;
  }

  public start(): Events {
    return [{ type: 'start', partial: this.message }];
  }

  /** Feeds one parsed event (the value of an SSE `data` line). */
  public push(event: ParsedEvent): Events {
    if (this.terminated) {
      return [];
    }
    if (!event.ok || !isRecord(event.value)) {
      return this.terminal('error', MALFORMED);
    }
    const envelope = event.value;
    const { error } = envelope;
    if (isRecord(error)) {
      const text = typeof error['message'] === 'string' ? error['message'] : 'unknown error';
      return this.terminal('error', `${PROVIDER_ID}: ${scrubSecrets(text)}`);
    }
    const payload = isRecord(envelope['response']) ? envelope['response'] : envelope;
    this.readMetadata(payload);
    const candidate = firstCandidate(payload);
    return isRecord(candidate) ? this.applyCandidate(candidate) : [];
  }

  /** The stream ended: `done`, or `error` when it ended without a finish reason. */
  public finish(): Events {
    if (this.terminated) {
      return [];
    }
    if (this.finishReason === undefined) {
      return this.terminal('error', UNEXPECTED_END);
    }
    this.message.rawStopReason = this.finishReason;
    const mapped = FINISH_MAP[this.finishReason];
    if (mapped === undefined) {
      return this.terminal('error', `${PROVIDER_ID}: generation stopped (${this.finishReason})`);
    }
    const out = this.closeBlock();
    const reason = mapped === 'stop' && this.toolCalls > 0 ? 'toolUse' : mapped;
    this.message.stopReason = reason;
    this.terminated = true;
    out.push({ type: 'done', reason, message: this.message });
    return out;
  }

  public abort(): Events {
    return this.terminated ? [] : this.terminal('aborted', `${PROVIDER_ID}: request aborted`);
  }

  public fail(text: string): Events {
    return this.terminated ? [] : this.terminal('error', text);
  }

  private readMetadata(payload: Record<string, unknown>): void {
    const responseId = optionalString(payload['responseId']);
    if (responseId !== undefined) {
      this.message.responseId = responseId;
    }
    const responseModel = optionalString(payload['modelVersion']);
    if (responseModel !== undefined) {
      this.message.responseModel = responseModel;
    }
    const { usageMetadata } = payload;
    if (isRecord(usageMetadata)) {
      this.message.usage = mapUsage(usageMetadata);
    }
  }

  private terminal(reason: 'aborted' | 'error', errorMessage: string): Events {
    const out = this.closeBlock();
    this.message.stopReason = reason;
    this.message.errorMessage = errorMessage;
    this.terminated = true;
    out.push({ type: 'error', reason, error: this.message });
    return out;
  }

  private applyCandidate(candidate: Record<string, unknown>): Events {
    const out: Events = [];
    for (const part of partsOf(candidate)) {
      out.push(...this.applyPart(part));
    }
    this.finishReason = optionalString(candidate['finishReason']) ?? this.finishReason;
    return out;
  }

  private applyPart(part: unknown): Events {
    if (!isRecord(part)) {
      return [];
    }
    const partSignature = optionalString(part['thoughtSignature']);
    const { functionCall, text } = part;
    if (isRecord(functionCall)) {
      return this.addToolCall(functionCall, partSignature);
    }
    const out =
      typeof text === 'string' && text !== ''
        ? this.appendText(part['thought'] === true ? 'thinking' : 'text', text)
        : [];
    this.signature = partSignature ?? this.signature;
    return out;
  }

  private closeBlock(): Events {
    const { open } = this;
    this.open = undefined;
    const { signature } = this;
    this.signature = undefined;
    const block = open === undefined ? undefined : this.message.content[open.index];
    if (open === undefined || block === undefined) {
      return [];
    }
    if (block.type === 'text') {
      if (signature !== undefined) {
        block.textSignature = signature;
      }
      return [
        { type: 'text_end', contentIndex: open.index, content: block.text, partial: this.message },
      ];
    }
    if (block.type === 'thinking') {
      if (signature !== undefined) {
        block.thinkingSignature = signature;
      }
      return [
        {
          type: 'thinking_end',
          contentIndex: open.index,
          content: block.thinking,
          partial: this.message,
        },
      ];
    }
    return [];
  }

  private openBlock(kind: 'text' | 'thinking', out: Events): Block {
    const { open } = this;
    if (open?.kind === kind) {
      return open;
    }
    out.push(...this.closeBlock());
    const index = this.message.content.length;
    this.message.content.push(
      kind === 'text' ? { type: 'text', text: '' } : { type: 'thinking', thinking: '' },
    );
    const block: Block = { kind, index };
    this.open = block;
    out.push({ type: `${kind}_start`, contentIndex: index, partial: this.message });
    return block;
  }

  private appendText(kind: 'text' | 'thinking', text: string): Events {
    const out: Events = [];
    const { index } = this.openBlock(kind, out);
    const block = this.message.content[index];
    if (block?.type === 'text') {
      block.text += text;
    } else if (block?.type === 'thinking') {
      block.thinking += text;
    }
    out.push({ type: `${kind}_delta`, contentIndex: index, delta: text, partial: this.message });
    return out;
  }

  private addToolCall(call: Record<string, unknown>, signature: string | undefined): Events {
    const out = this.closeBlock();
    this.toolCalls += 1;
    const { args } = call;
    const valid = isJsonObject(args);
    const toolCall: ToolCall = {
      type: 'toolCall',
      id: `ag_${this.toolCalls}`,
      name: typeof call['name'] === 'string' ? call['name'] : '',
      arguments: valid ? args : {},
      ...(signature === undefined ? {} : { thoughtSignature: signature }),
      ...(valid || args === undefined
        ? {}
        : { argumentsError: `${PROVIDER_ID}: tool arguments were not an object` }),
    };
    const index = this.message.content.length;
    this.message.content.push(toolCall);
    out.push(
      { type: 'toolcall_start', contentIndex: index, partial: this.message },
      {
        type: 'toolcall_delta',
        contentIndex: index,
        delta: JSON.stringify(toolCall.arguments),
        partial: this.message,
      },
      { type: 'toolcall_end', contentIndex: index, toolCall, partial: this.message },
    );
    return out;
  }
}

/** Creates the assembler for one response. */
export function createAssembler(
  model: Model<Api>,
  now: () => number = () => Date.now(),
): Assembler {
  return new Assembler(model, now);
}
