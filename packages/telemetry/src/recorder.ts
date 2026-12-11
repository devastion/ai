import { randomBytes } from 'node:crypto';
import type { JsonObject } from '@devastion/config';
import type { TraceContext } from './traceparent.ts';

export type AttributeValue =
  | string
  | number
  | boolean
  | Array<string>
  | JsonObject
  | Array<JsonObject>;

export type Attributes = Record<string, AttributeValue>;

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 'internal' | 'client';
  startTime: number;
  endTime: number;
  error: boolean;
  attributes: Attributes;
}

interface OpenSpan {
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: Span['kind'];
  startTime: number;
  attributes: Attributes;
}

export interface ModelResponse {
  provider: string;
  model: string;
  responseModel?: string;
  stopReason: string;
  usage: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning?: number;
    cost: { total: number; totalFromProvider?: boolean };
  };
}

export type SpanSink = (span: Span) => void;

export interface TurnEntryIds {
  message: string;
  toolResults: Record<string, string>;
}

const HELD_OPERATIONS = new Set(['chat', 'execute_tool']);

export interface SessionTotals {
  runs: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  toolCalls: number;
}

function entryIdFor(span: Span, entryIds?: TurnEntryIds): string | undefined {
  if (entryIds === undefined) {
    return undefined;
  }
  if (span.attributes['gen_ai.operation.name'] === 'chat') {
    return entryIds.message;
  }
  const callId = span.attributes['gen_ai.tool.call.id'];
  return typeof callId === 'string' ? entryIds.toolResults[callId] : undefined;
}

export function numberAttribute(attributes: Attributes, key: string): number {
  const value = attributes[key];
  return typeof value === 'number' ? value : 0;
}

export class Recorder {
  readonly trace: TraceContext;
  private readonly closedTotals: SessionTotals = {
    runs: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    toolCalls: 0,
  };
  private session: OpenSpan | undefined;
  private subagentDefinition: string | undefined;
  private run: OpenSpan | undefined;
  private turn: OpenSpan | undefined;
  private modelStartTime: number | undefined;
  private readonly tools = new Map<string, OpenSpan>();
  private held: Array<Span> = [];
  private readonly sessionId: string;
  private readonly sink: SpanSink;
  private readonly now: () => number;
  private readonly onClose: SpanSink;

  constructor(
    sessionId: string,
    sink: SpanSink,
    parent?: TraceContext,
    now = Date.now,
    onClose: SpanSink = () => {},
  ) {
    this.sessionId = sessionId;
    this.sink = sink;
    this.trace = parent ?? { traceId: randomBytes(16).toString('hex') };
    this.now = now;
    this.onClose = onClose;
  }

  sessionStart(
    reason: string,
    sessionFile?: string,
    subagentDefinition?: string,
  ): void {
    this.subagentDefinition = subagentDefinition;
    this.session = {
      ...this.open('session', 'internal', undefined, {
        'gen_ai.conversation.id': this.sessionId,
        'pi.session.id': this.sessionId,
        'pi.session.start_reason': reason,
        ...(sessionFile !== undefined && { 'pi.session.file': sessionFile }),
        ...this.subagentAttribute(),
      }),
      ...(this.trace.parentSpanId !== undefined && {
        parentSpanId: this.trace.parentSpanId,
      }),
    };
  }

  agentStart(agentName: string): void {
    this.run = this.open(
      `invoke_agent ${agentName}`,
      'internal',
      this.session,
      {
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': agentName,
        'gen_ai.conversation.id': this.sessionId,
        ...this.subagentAttribute(),
      },
    );
  }

  private subagentAttribute(): Attributes {
    return this.subagentDefinition === undefined
      ? {}
      : { 'pi.subagent.definition': this.subagentDefinition };
  }

  agentEnd(stopReason: string | undefined): void {
    this.endTools();
    this.flushHeld();
    this.close(this.turn);
    this.turn = undefined;
    if (this.run && stopReason !== undefined) {
      this.run.attributes['pi.run.stop_reason'] = stopReason;
    }
    this.close(this.run, stopReason === 'error');
    this.run = undefined;
  }

  turnStart(index: number, timestamp?: number): void {
    this.turn = this.open(
      'turn',
      'internal',
      this.run ?? this.session,
      { 'pi.turn.index': index },
      timestamp,
    );
  }

  turnEnd(outcome: string, entryIds?: TurnEntryIds): void {
    this.endTools();
    this.flushHeld(entryIds);
    if (this.turn) {
      this.turn.attributes['pi.turn.outcome'] = outcome;
    }
    this.close(this.turn, outcome === 'error');
    this.turn = undefined;
  }

  modelStart(): void {
    this.modelStartTime = this.now();
  }

  modelResponse(response: ModelResponse, content: Attributes = {}): string {
    const { usage } = response;
    const failed = response.stopReason === 'error';
    const reasoning = usage.reasoning ?? 0;
    const attributes = {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': response.provider,
      'gen_ai.request.model': response.model,
      'gen_ai.conversation.id': this.sessionId,
      'gen_ai.response.finish_reasons': [response.stopReason],
      'gen_ai.usage.input_tokens':
        usage.input + usage.cacheRead + usage.cacheWrite,
      'gen_ai.usage.output_tokens': usage.output,
      'pi.cost.total': usage.cost.total,
      'pi.cost.from_provider': usage.cost.totalFromProvider === true,
      ...(response.responseModel !== undefined && {
        'gen_ai.response.model': response.responseModel,
      }),
      ...(usage.cacheRead > 0 && {
        'gen_ai.usage.cache_read.input_tokens': usage.cacheRead,
      }),
      ...(usage.cacheWrite > 0 && {
        'gen_ai.usage.cache_write.input_tokens': usage.cacheWrite,
      }),
      ...(reasoning > 0 && {
        'gen_ai.usage.reasoning.output_tokens': reasoning,
      }),
      ...(failed && { 'error.type': '_OTHER' }),
    } satisfies Attributes;
    const span = this.open(
      `chat ${response.model}`,
      'client',
      this.turn ?? this.run ?? this.session,
      { ...attributes, ...content },
      this.modelStartTime ?? this.turn?.startTime,
    );
    this.modelStartTime = undefined;
    this.close(span, failed);
    return span.spanId;
  }

  toolStart(
    toolCallId: string,
    toolName: string,
    parentToolCallId?: string,
    content: Attributes = {},
  ): string {
    const parent =
      (parentToolCallId !== undefined && this.tools.get(parentToolCallId)) ||
      this.turn ||
      this.run ||
      this.session;
    const span = this.open(`execute_tool ${toolName}`, 'internal', parent, {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': toolName,
      'gen_ai.tool.call.id': toolCallId,
      'gen_ai.conversation.id': this.sessionId,
      ...content,
    });
    this.tools.set(toolCallId, span);
    return span.spanId;
  }

  toolEnd(
    toolCallId: string,
    isError: boolean,
    durationMs?: number,
    content: Attributes = {},
  ): void {
    const span = this.tools.get(toolCallId);
    if (!span) {
      return;
    }
    this.tools.delete(toolCallId);
    Object.assign(span.attributes, content);
    if (durationMs !== undefined) {
      span.attributes['pi.tool.duration_ms'] = durationMs;
    }
    span.attributes['pi.tool.is_error'] = isError;
    if (isError) {
      span.attributes['error.type'] = 'tool_error';
    }
    this.close(span, isError);
  }

  totals(): SessionTotals {
    return { ...this.closedTotals };
  }

  sessionEnd(reason: string): void {
    this.agentEnd(undefined);
    if (this.session) {
      this.session.attributes['pi.session.end_reason'] = reason;
    }
    this.close(this.session);
    this.session = undefined;
  }

  private endTools(): void {
    for (const id of [...this.tools.keys()].toReversed()) {
      this.toolEnd(id, false);
    }
  }

  private open(
    name: string,
    kind: Span['kind'],
    parent: OpenSpan | undefined,
    attributes: Attributes,
    startTime = this.now(),
  ): OpenSpan {
    return {
      spanId: randomBytes(8).toString('hex'),
      ...(parent && { parentSpanId: parent.spanId }),
      name,
      kind,
      startTime,
      attributes,
    };
  }

  private close(span: OpenSpan | undefined, error = false): void {
    if (!span) {
      return;
    }
    const closed = {
      ...span,
      traceId: this.trace.traceId,
      endTime: this.now(),
      error,
    };
    this.addToTotals(closed);
    this.onClose(closed);
    if (this.isHeld(closed)) {
      this.held.push(closed);
      return;
    }
    this.sink(closed);
  }

  private isHeld(span: Span): boolean {
    return (
      this.turn !== undefined &&
      span.parentSpanId === this.turn.spanId &&
      HELD_OPERATIONS.has(String(span.attributes['gen_ai.operation.name']))
    );
  }

  private flushHeld(entryIds?: TurnEntryIds): void {
    for (const span of this.held.splice(0)) {
      const entryId = entryIdFor(span, entryIds);
      if (entryId !== undefined) {
        span.attributes['pi.session.entry_id'] = entryId;
      }
      this.sink(span);
    }
  }

  private addToTotals({ attributes }: Span): void {
    const totals = this.closedTotals;
    switch (attributes['gen_ai.operation.name']) {
      case 'invoke_agent': {
        totals.runs++;
        break;
      }
      case 'chat': {
        totals.modelCalls++;
        totals.inputTokens += numberAttribute(
          attributes,
          'gen_ai.usage.input_tokens',
        );
        totals.outputTokens += numberAttribute(
          attributes,
          'gen_ai.usage.output_tokens',
        );
        totals.cost += numberAttribute(attributes, 'pi.cost.total');
        break;
      }
      case 'execute_tool': {
        totals.toolCalls++;
        break;
      }
      default:
    }
  }
}
