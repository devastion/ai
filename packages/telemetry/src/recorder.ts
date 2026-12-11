import { randomBytes } from 'node:crypto';
import { formatTraceparent } from './traceparent.ts';
import type { TraceContext } from './traceparent.ts';

export type AttributeValue = string | number | boolean | Array<string>;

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

export interface SessionTotals {
  runs: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  toolCalls: number;
}

export class Recorder {
  readonly traceId: string;
  readonly parentSpanId: string | undefined;
  private readonly closedTotals: SessionTotals = {
    runs: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cost: 0,
    toolCalls: 0,
  };
  private session: OpenSpan | undefined;
  private run: OpenSpan | undefined;
  private turn: OpenSpan | undefined;
  private modelStartTime: number | undefined;
  private readonly tools = new Map<string, OpenSpan>();
  private readonly sessionId: string;
  private readonly sink: SpanSink;
  private readonly now: () => number;

  constructor(
    sessionId: string,
    sink: SpanSink,
    parent?: TraceContext,
    now = Date.now,
  ) {
    this.sessionId = sessionId;
    this.sink = sink;
    this.traceId = parent?.traceId ?? randomBytes(16).toString('hex');
    this.parentSpanId = parent?.parentSpanId;
    this.now = now;
  }

  sessionStart(reason: string): void {
    this.session = {
      ...this.open('session', 'internal', undefined, {
        'gen_ai.conversation.id': this.sessionId,
        'pi.session.id': this.sessionId,
        'pi.session.start_reason': reason,
      }),
      ...(this.parentSpanId !== undefined && {
        parentSpanId: this.parentSpanId,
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
      },
    );
  }

  agentEnd(stopReason: string | undefined): void {
    this.endTools();
    this.close(this.turn);
    this.turn = undefined;
    if (this.run && stopReason !== undefined) {
      this.run.attributes['pi.run.stop_reason'] = stopReason;
    }
    if (this.run) {
      this.closedTotals.runs++;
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

  turnEnd(outcome: string): void {
    this.endTools();
    if (this.turn) {
      this.turn.attributes['pi.turn.outcome'] = outcome;
    }
    this.close(this.turn, outcome === 'error');
    this.turn = undefined;
  }

  modelStart(): void {
    this.modelStartTime = this.now();
  }

  modelResponse(response: ModelResponse): void {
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
      attributes,
      this.modelStartTime ?? this.turn?.startTime,
    );
    this.modelStartTime = undefined;
    this.closedTotals.modelCalls++;
    this.closedTotals.inputTokens += attributes['gen_ai.usage.input_tokens'];
    this.closedTotals.outputTokens += usage.output;
    this.closedTotals.cost += usage.cost.total;
    this.close(span, failed);
  }

  toolStart(
    toolCallId: string,
    toolName: string,
    parentToolCallId?: string,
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
    });
    this.tools.set(toolCallId, span);
    return formatTraceparent(this.traceId, span.spanId);
  }

  toolEnd(toolCallId: string, isError: boolean, durationMs?: number): void {
    const span = this.tools.get(toolCallId);
    if (!span) {
      return;
    }
    this.tools.delete(toolCallId);
    if (durationMs !== undefined) {
      span.attributes['pi.tool.duration_ms'] = durationMs;
    }
    span.attributes['pi.tool.is_error'] = isError;
    if (isError) {
      span.attributes['error.type'] = 'tool_error';
    }
    this.closedTotals.toolCalls++;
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
    this.sink({
      ...span,
      traceId: this.traceId,
      endTime: this.now(),
      error,
    });
  }
}
