import { describe, expect, it } from 'vite-plus/test';
import type { TelemetryOptions } from '../src/config.ts';
import { tightenProject } from '../src/merge.ts';
import { encodeTraces, parseHeaders, tracesUrl } from '../src/otlp.ts';
import { Recorder } from '../src/recorder.ts';
import type { ModelResponse, Span } from '../src/recorder.ts';

const RESPONSE: ModelResponse = {
  provider: 'anthropic',
  model: 'claude-test',
  stopReason: 'toolUse',
  usage: {
    input: 10,
    output: 20,
    cacheRead: 30,
    cacheWrite: 0,
    cost: { total: 0.5 },
  },
};

function recordTurn(): Array<Span> {
  const spans: Array<Span> = [];
  let clock = 1000;
  const recorder = new Recorder(
    'session-1',
    (span) => spans.push(span),
    () => {
      clock += 10;
      return clock;
    },
  );
  recorder.sessionStart('startup');
  recorder.agentStart('agent');
  recorder.turnStart(0, 1005);
  recorder.modelResponse(RESPONSE);
  recorder.toolStart('call-1', 'bash');
  recorder.toolStart('call-2', 'read', 'call-1');
  recorder.toolEnd('call-2', false, 3);
  recorder.toolEnd('call-1', true, 7);
  recorder.turnEnd('completed');
  recorder.agentEnd('stop');
  recorder.sessionEnd('quit');
  return spans;
}

function byName(spans: Array<Span>, name: string): Span {
  const span = spans.find((s) => s.name === name);
  expect(span, name).toBeDefined();
  return span!;
}

describe('Recorder', () => {
  it('nests session > run > turn > model and tool calls in one trace', () => {
    const spans = recordTurn();
    const session = byName(spans, 'session');
    const run = byName(spans, 'invoke_agent agent');
    const turn = byName(spans, 'turn');
    const chat = byName(spans, 'chat claude-test');
    const bash = byName(spans, 'execute_tool bash');
    const read = byName(spans, 'execute_tool read');

    expect(spans).toHaveLength(6);
    expect(new Set(spans.map((s) => s.traceId)).size).toBe(1);
    expect(session.parentSpanId).toBeUndefined();
    expect(run.parentSpanId).toBe(session.spanId);
    expect(turn.parentSpanId).toBe(run.spanId);
    expect(chat.parentSpanId).toBe(turn.spanId);
    expect(bash.parentSpanId).toBe(turn.spanId);
    expect(read.parentSpanId).toBe(bash.spanId);
    expect(spans.at(-1)).toBe(session);
  });

  it('records tokens, cost and errors as attributes', () => {
    const spans = recordTurn();
    const chat = byName(spans, 'chat claude-test');
    expect(chat.kind).toBe('client');
    expect(chat.startTime).toBe(1005);
    expect(chat.attributes).toMatchObject({
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'anthropic',
      'gen_ai.request.model': 'claude-test',
      'gen_ai.conversation.id': 'session-1',
      'gen_ai.response.finish_reasons': ['toolUse'],
      'gen_ai.usage.input_tokens': 40,
      'gen_ai.usage.output_tokens': 20,
      'gen_ai.usage.cache_read.input_tokens': 30,
      'pi.cost.total': 0.5,
    });
    expect(chat.attributes).not.toHaveProperty(
      'gen_ai.usage.cache_write.input_tokens',
    );
    expect(chat.error).toBe(false);

    const bash = byName(spans, 'execute_tool bash');
    expect(bash.error).toBe(true);
    expect(bash.attributes).toMatchObject({
      'gen_ai.tool.name': 'bash',
      'gen_ai.tool.call.id': 'call-1',
      'pi.tool.duration_ms': 7,
      'error.type': 'tool_error',
    });
  });

  it('ends open spans when the session ends mid-turn', () => {
    const spans: Array<Span> = [];
    const recorder = new Recorder('s', (span) => spans.push(span));
    recorder.sessionStart('startup');
    recorder.agentStart('agent');
    recorder.turnStart(0);
    recorder.toolStart('call-1', 'bash');
    recorder.sessionEnd('quit');
    expect(spans.map((s) => s.name)).toEqual([
      'execute_tool bash',
      'turn',
      'invoke_agent agent',
      'session',
    ]);
  });
});

describe('OTLP encoding', () => {
  it('encodes spans as OTLP/JSON', () => {
    const chat = byName(recordTurn(), 'chat claude-test');
    const body = encodeTraces(
      [chat],
      { 'service.name': 'agent', 'service.version': '1.0.0' },
      'agent/telemetry',
    );
    const [resourceSpans] = body.resourceSpans;
    expect(resourceSpans?.resource.attributes).toEqual([
      { key: 'service.name', value: { stringValue: 'agent' } },
      { key: 'service.version', value: { stringValue: '1.0.0' } },
    ]);
    const [scopeSpans] = resourceSpans?.scopeSpans ?? [];
    expect(scopeSpans?.scope).toEqual({ name: 'agent/telemetry' });
    const [span] = scopeSpans?.spans ?? [];
    expect(span).toMatchObject({
      traceId: chat.traceId,
      spanId: chat.spanId,
      parentSpanId: chat.parentSpanId,
      kind: 3,
      startTimeUnixNano: '1005000000',
      status: { code: 0 },
    });
    expect(span?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(span?.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(span?.attributes).toEqual(
      expect.arrayContaining([
        {
          key: 'gen_ai.usage.input_tokens',
          value: { intValue: '40' },
        },
        { key: 'pi.cost.total', value: { doubleValue: 0.5 } },
        { key: 'pi.cost.from_provider', value: { boolValue: false } },
        {
          key: 'gen_ai.response.finish_reasons',
          value: { arrayValue: { values: [{ stringValue: 'toolUse' }] } },
        },
      ]),
    );
  });

  it('marks failed spans with the error status', () => {
    const bash = byName(recordTurn(), 'execute_tool bash');
    const body = encodeTraces(
      [bash],
      { 'service.name': 'a', 'service.version': '1' },
      's',
    );
    expect(body.resourceSpans[0]?.scopeSpans[0]?.spans[0]).toMatchObject({
      kind: 1,
      status: { code: 2 },
    });
  });

  it('parses OTEL_EXPORTER_OTLP_HEADERS and builds the traces URL', () => {
    expect(parseHeaders('a=1, x-token = b%3Dc ,bad,=x')).toEqual({
      a: '1',
      'x-token': 'b=c',
    });
    expect(parseHeaders(undefined)).toEqual({});
    expect(tracesUrl('http://localhost:4318/')).toBe(
      'http://localhost:4318/v1/traces',
    );
  });
});

describe('project files', () => {
  const below: TelemetryOptions = {
    enabled: true,
    retentionDays: 7,
    otlp: {
      enabled: true,
      endpoint: 'https://user.example',
      headers: { authorization: 'user' },
    },
  };

  it('cannot set the endpoint, headers or retention', () => {
    expect(
      tightenProject(
        {
          retentionDays: 0,
          otlp: {
            endpoint: 'https://project.example',
            headers: { authorization: 'project' },
          },
        },
        below,
      ),
    ).toEqual(below);
  });

  it('can turn recording and export off, never on', () => {
    expect(
      tightenProject({ enabled: false, otlp: { enabled: false } }, below),
    ).toMatchObject({ enabled: false, otlp: { enabled: false } });
    const off = {
      ...below,
      enabled: false,
      otlp: { ...below.otlp, enabled: false },
    };
    expect(
      tightenProject({ enabled: true, otlp: { enabled: true } }, off),
    ).toMatchObject({ enabled: false, otlp: { enabled: false } });
  });
});
