import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { APP_NAME, createEventBus } from '@earendil-works/pi-coding-agent';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { TelemetryOptions } from '../src/config.ts';
import { deleteOldFiles } from '../src/files.ts';
import telemetry from '../src/index.ts';
import { tightenProject } from '../src/merge.ts';
import {
  encodeTraces,
  OtlpExporter,
  parseHeaders,
  signalUrl,
  tracesUrl,
} from '../src/otlp.ts';
import { encodeLogs, inferenceEvent } from '../src/logs.ts';
import {
  encodeMetrics,
  MetricsAggregator,
  MetricsReader,
  metricsPoster,
} from '../src/metrics.ts';
import type { MetricData } from '../src/metrics.ts';
import type { LogRecord } from '../src/logs.ts';
import { Recorder } from '../src/recorder.ts';
import type { ModelResponse, Span } from '../src/recorder.ts';
import { parseTraceparent } from '../src/traceparent.ts';
import { MATCHER_EVENT, configuredRedact } from '@devastion/redact/matcher';
import type { TraceContext } from '../src/traceparent.ts';

const fixture = vi.hoisted(() => ({
  stateDir: '',
  options: {
    enabled: true,
    retentionDays: 0,
    content: { capture: '', maxLength: 16_384 },
    otlp: {
      enabled: false,
      metrics: true,
      logs: true,
      endpoint: '',
      headers: {},
    },
  },
  sources: {} as Record<string, string>,
}));

vi.mock('@devastion/config/extension', () => ({
  defineExtensionConfig: () => ({
    get: () => fixture.options,
    sources: () => fixture.sources,
  }),
}));

vi.mock('@earendil-works/pi-coding-agent', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getStateDir: () => fixture.stateDir,
}));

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

function recordTurn(parent?: TraceContext): Array<Span> {
  const spans: Array<Span> = [];
  let clock = 1000;
  const recorder = new Recorder(
    'session-1',
    (span) => spans.push(span),
    parent,
    () => {
      clock += 10;
      return clock;
    },
  );
  recorder.sessionStart('startup');
  recorder.agentStart('agent');
  recorder.turnStart(0, 1005);
  recorder.modelStart();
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

describe('parseTraceparent', () => {
  const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
  const SPAN_ID = '00f067aa0ba902b7';

  it('accepts a version 00 value', () => {
    expect(parseTraceparent(`00-${TRACE_ID}-${SPAN_ID}-01`)).toEqual({
      traceId: TRACE_ID,
      parentSpanId: SPAN_ID,
    });
  });

  it.each([
    ['wrong version', `01-${TRACE_ID}-${SPAN_ID}-01`],
    ['short trace id', `00-${TRACE_ID.slice(1)}-${SPAN_ID}-01`],
    ['long span id', `00-${TRACE_ID}-${SPAN_ID}0-01`],
    ['short flags', `00-${TRACE_ID}-${SPAN_ID}-1`],
    ['non-hex', `00-${TRACE_ID.slice(1)}g-${SPAN_ID}-01`],
    ['all-zero trace id', `00-${'0'.repeat(32)}-${SPAN_ID}-01`],
    ['all-zero span id', `00-${TRACE_ID}-${'0'.repeat(16)}-01`],
  ])('rejects a %s', (_reason, value) => {
    expect(parseTraceparent(value)).toBeUndefined();
  });
});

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

  it('joins the parent trace and parents the session span on it', () => {
    const parent = {
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      parentSpanId: '00f067aa0ba902b7',
    };
    const spans = recordTurn(parent);
    expect(spans).toHaveLength(6);
    expect(spans.every((s) => s.traceId === parent.traceId)).toBe(true);
    expect(byName(spans, 'session').parentSpanId).toBe('00f067aa0ba902b7');
  });

  it('starts a new trace without a parent context', () => {
    const first = recordTurn();
    const second = recordTurn();
    expect(first[0]?.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(second[0]?.traceId).not.toBe(first[0]?.traceId);
    expect(byName(first, 'session').parentSpanId).toBeUndefined();
  });

  it('records tokens, cost and errors as attributes', () => {
    const spans = recordTurn();
    const chat = byName(spans, 'chat claude-test');
    expect(chat.kind).toBe('client');
    expect(chat.startTime).toBe(1030);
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
      'pi.tool.is_error': true,
      'error.type': 'tool_error',
    });
    expect(byName(spans, 'execute_tool read').attributes).toMatchObject({
      'pi.tool.is_error': false,
    });
    expect(byName(spans, 'session').attributes).toMatchObject({
      'pi.session.id': 'session-1',
    });
  });

  it('names the Subagent definition on the session and invoke_agent spans of a child run only', () => {
    const spans: Array<Span> = [];
    const recorder = new Recorder('s', (span) => spans.push(span));
    recorder.sessionStart('startup', undefined, 'scout');
    recorder.agentStart('agent');
    recorder.agentEnd('stop');
    recorder.sessionEnd('quit');

    expect(byName(spans, 'session').attributes).toMatchObject({
      'pi.subagent.definition': 'scout',
    });
    expect(byName(spans, 'invoke_agent agent').attributes).toMatchObject({
      'pi.subagent.definition': 'scout',
    });
    for (const span of recordTurn()) {
      expect(span.attributes).not.toHaveProperty('pi.subagent.definition');
    }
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
  it('encodes structured attributes as OTLP kvlist and array values', () => {
    const chat = byName(recordTurn(), 'chat claude-test');
    const [resourceSpans] = encodeTraces(
      [
        {
          ...chat,
          attributes: {
            'gen_ai.input.messages': [{ role: 'user', parts: [] }],
            'pi.test.object': { a: 1, b: [true, null] },
          },
        },
      ],
      { 'service.name': 'agent', 'service.version': '1.0.0' },
      'agent/telemetry',
    ).resourceSpans;
    const attributes = resourceSpans?.scopeSpans[0]?.spans[0]?.attributes ?? [];
    expect(attributes).toEqual([
      {
        key: 'gen_ai.input.messages',
        value: {
          arrayValue: {
            values: [
              {
                kvlistValue: {
                  values: [
                    { key: 'role', value: { stringValue: 'user' } },
                    { key: 'parts', value: { arrayValue: { values: [] } } },
                  ],
                },
              },
            ],
          },
        },
      },
      {
        key: 'pi.test.object',
        value: {
          kvlistValue: {
            values: [
              { key: 'a', value: { intValue: '1' } },
              {
                key: 'b',
                value: { arrayValue: { values: [{ boolValue: true }, {}] } },
              },
            ],
          },
        },
      },
    ]);
  });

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
      startTimeUnixNano: '1030000000',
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

describe('OTLP export', () => {
  const resource = { 'service.name': 'a', 'service.version': '1' };

  interface ExportRun {
    posts: Array<RequestInit>;
    errors: Array<string>;
    it: OtlpExporter;
  }

  function exporter(respond: () => Promise<Response>): ExportRun {
    const posts: Array<RequestInit> = [];
    const errors: Array<string> = [];
    const fake: typeof fetch = async (_url, init) => {
      posts.push(init ?? {});
      return respond();
    };
    return {
      posts,
      errors,
      it: new OtlpExporter({
        url: 'http://collector/v1/traces',
        headers: { authorization: 'token' },
        encode: (batch) => encodeTraces(batch, resource, 's'),
        onError: (reason) => errors.push(reason),
        fetch: fake,
      }),
    };
  }

  it('posts queued spans as OTLP/JSON with the headers at shutdown', async () => {
    const run = exporter(async () => new Response(null, { status: 200 }));
    for (const span of recordTurn()) {
      run.it.add(span);
    }
    await run.it.shutdown();
    expect(run.posts).toHaveLength(1);
    expect(run.posts[0]?.headers).toMatchObject({
      authorization: 'token',
      'content-type': 'application/json',
    });
    const body: unknown = JSON.parse(String(run.posts[0]?.body));
    expect(body).toMatchObject({
      resourceSpans: [{ scopeSpans: [{ spans: expect.any(Array) }] }],
    });
    expect(run.errors).toEqual([]);
  });

  it('retries a failed batch once, then drops it and reports why', async () => {
    const run = exporter(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    run.it.add(byName(recordTurn(), 'session'));
    await run.it.shutdown(5000);
    expect(run.posts).toHaveLength(2);
    expect(run.errors).toEqual(['1 spans dropped: connect ECONNREFUSED']);
  });

  it('posts to the traces path of an endpoint with a query string, keeping the query at the end', async () => {
    const targets: Array<RequestInfo | URL> = [];
    const sender = new OtlpExporter({
      url: tracesUrl('https://collector.example/base?api_key=x'),
      headers: {},
      encode: (batch) => encodeTraces(batch, resource, 's'),
      onError: () => {},
      fetch: async (target) => {
        targets.push(target);
        return new Response(null, { status: 200 });
      },
    });
    sender.add(byName(recordTurn(), 'session'));
    await sender.shutdown();
    expect(targets).toEqual([
      'https://collector.example/base/v1/traces?api_key=x',
    ]);
  });

  it('counts the spans it sent', async () => {
    const run = exporter(async () => new Response(null, { status: 200 }));
    for (const span of recordTurn()) {
      run.it.add(span);
    }
    await run.it.shutdown();
    expect(run.it.counts()).toEqual({ sent: 6, dropped: 0, failedBatches: 0 });
  });

  it('counts a batch dropped after the retry as dropped spans and a failed batch', async () => {
    const run = exporter(async () => new Response(null, { status: 503 }));
    for (const span of recordTurn()) {
      run.it.add(span);
    }
    await run.it.shutdown(5000);
    expect(run.it.counts()).toEqual({ sent: 0, dropped: 6, failedBatches: 1 });
  });

  it('counts spans dropped because the queue is full', async () => {
    const run = exporter(async () => new Promise<Response>(() => {}));
    const span = byName(recordTurn(), 'session');
    for (let i = 0; i < 512 + 2048 + 3; i++) {
      run.it.add(span);
    }
    expect(run.it.counts()).toEqual({ sent: 0, dropped: 3, failedBatches: 0 });
    await run.it.shutdown(10);
  });
});

describe('retention', () => {
  const DAY_S = 24 * 60 * 60;

  it('deletes session files older than retentionDays, and none for 0', async () => {
    const dir = await mkdtemp(join(process.env.TMPDIR ?? '/tmp', 'telemetry-'));
    try {
      const now = Date.now();
      const age = async (name: string, days: number): Promise<void> => {
        await writeFile(join(dir, name), '');
        const time = now / 1000 - days * DAY_S;
        await utimes(join(dir, name), time, time);
      };
      await age('old.jsonl', 31);
      await age('new.jsonl', 1);
      await age('old.txt', 31);

      await deleteOldFiles(dir, 0, now);
      expect((await readdir(dir)).toSorted()).toEqual([
        'new.jsonl',
        'old.jsonl',
        'old.txt',
      ]);

      await deleteOldFiles(dir, 30, now);
      expect((await readdir(dir)).toSorted()).toEqual(['new.jsonl', 'old.txt']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('project files', () => {
  const below: TelemetryOptions = {
    enabled: true,
    retentionDays: 7,
    content: { capture: 'SPAN_ONLY', maxLength: 100 },
    otlp: {
      enabled: true,
      metrics: true,
      logs: true,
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

interface HookEvent {
  reason?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  turnIndex?: number;
  outcome?: string;
  message?: {
    role: string;
    content?: unknown;
    timestamp?: number;
  } & Partial<ModelResponse>;
  messages?: Array<unknown>;
  args?: unknown;
  result?: unknown;
  messageEntryId?: string;
  toolResults?: Array<unknown>;
  toolResultEntryIds?: Array<string>;
}

interface FakeCtx {
  hasUI: boolean;
  sessionManager: { getSessionId(): string; getSessionFile(): string };
  getSystemPrompt(): string;
}

type Handler = (
  event: HookEvent & { type: string },
  ctx: FakeCtx,
) => Promise<void> | void;

interface Command {
  handler(args: string, ctx: FakeCtx): Promise<void> | void;
}

interface FakeApi {
  on(event: string, handler: Handler): void;
  registerCommand(name: string, command: Command): void;
  events: ReturnType<typeof createEventBus>;
}

function asApi(fake: FakeApi): ExtensionAPI {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, quality/no-chained-type-assertions -- a deliberately partial fake of Pi's API
  return fake as unknown as ExtensionAPI;
}

async function writtenSpans(): Promise<Array<Span>> {
  const file = join(
    fixture.stateDir,
    'extensions',
    'telemetry',
    'session-1.jsonl',
  );
  const lines = (await readFile(file, 'utf8')).trim().split('\n');
  return lines.map((line): Span => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the file holds the spans the extension wrote
    return JSON.parse(line) as Span;
  });
}

interface Session {
  fire(type: string, payload?: HookEvent): Promise<void>;
  showTelemetry(): Promise<string>;
  published: Array<unknown>;
  emit(channel: string, data: unknown): void;
}

async function startSession(): Promise<Session> {
  fixture.stateDir = await mkdtemp(
    join(process.env.TMPDIR ?? '/tmp', 'telemetry-'),
  );
  const handlers = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const events = createEventBus();
  const published: Array<unknown> = [];
  events.on('telemetry:tool-span', (data) => published.push(data));
  telemetry(
    asApi({
      on: (event, handler) => {
        handlers.set(event, handler);
      },
      registerCommand: (name, command) => {
        commands.set(name, command);
      },
      events,
    }),
  );
  const ctx: FakeCtx = {
    hasUI: false,
    sessionManager: {
      getSessionId: () => 'session-1',
      getSessionFile: () => '/sessions/session-1.jsonl',
    },
    getSystemPrompt: () => 'You are a test agent.',
  };
  const fire = async (type: string, payload: HookEvent = {}) =>
    handlers.get(type)?.({ type, ...payload }, ctx);
  const showTelemetry = async (): Promise<string> => {
    const written: Array<string> = [];
    const stdout = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk) => {
        written.push(String(chunk));
        return true;
      });
    try {
      await commands.get('telemetry')?.handler('', ctx);
    } finally {
      stdout.mockRestore();
    }
    return written.join('');
  };
  await fire('session_start', { reason: 'startup' });
  return {
    fire,
    showTelemetry,
    published,
    emit: (channel, data) => events.emit(channel, data),
  };
}

async function runToolCall(): Promise<Array<unknown>> {
  const { fire, published } = await startSession();
  await fire('tool_execution_start', {
    toolCallId: 'call-1',
    toolName: 'bash',
  });
  await fire('tool_execution_end', {
    toolCallId: 'call-1',
    toolName: 'bash',
    isError: false,
  });
  await fire('session_shutdown', { reason: 'quit' });
  return published;
}

describe('tool span publishing', () => {
  afterEach(async () => {
    await rm(fixture.stateDir, { recursive: true, force: true });
    fixture.options.enabled = true;
  });

  it('publishes the traceparent of the execute_tool span on tool_execution_start', async () => {
    const published = await runToolCall();
    const spans = await writtenSpans();
    const session = byName(spans, 'session');
    const tool = byName(spans, 'execute_tool bash');
    expect(published).toEqual([
      {
        toolCallId: 'call-1',
        traceparent: `00-${session.traceId}-${tool.spanId}-01`,
      },
    ]);
  });

  it('publishes nothing when telemetry is disabled', async () => {
    fixture.options.enabled = false;
    expect(await runToolCall()).toEqual([]);
  });
});

async function runOneTurn(session: Session): Promise<void> {
  const { fire } = session;
  await fire('agent_start');
  await fire('turn_start', { turnIndex: 0 });
  await fire('message_start', { message: { role: 'assistant' } });
  await fire('message_end', { message: { role: 'assistant', ...RESPONSE } });
  await fire('tool_execution_start', {
    toolCallId: 'call-1',
    toolName: 'bash',
  });
  await fire('tool_execution_end', {
    toolCallId: 'call-1',
    toolName: 'bash',
    isError: false,
  });
  await fire('turn_end', {
    outcome: 'completed',
    messageEntryId: 'e-1',
    toolResults: [],
    toolResultEntryIds: [],
  });
  await fire('agent_end', { messages: [] });
}

describe('Subagent attribution', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(fixture.stateDir, { recursive: true, force: true });
  });

  it('records the definition a parent names in the environment on the session and invoke_agent spans', async () => {
    vi.stubEnv(`${APP_NAME.toUpperCase()}_SUBAGENT`, 'reviewer');
    const session = await startSession();
    await runOneTurn(session);
    await session.fire('session_shutdown', { reason: 'quit' });
    const spans = await writtenSpans();

    for (const name of ['session', `invoke_agent ${APP_NAME}`]) {
      expect(byName(spans, name).attributes).toMatchObject({
        'pi.subagent.definition': 'reviewer',
      });
    }
  });
});

describe('/telemetry', () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(fixture.stateDir, { recursive: true, force: true });
    fixture.options.enabled = true;
    fixture.options.otlp = {
      enabled: false,
      metrics: true,
      logs: true,
      endpoint: '',
      headers: {},
    };
    fixture.sources = {};
  });

  it('shows per-signal export state and the capture setting', async () => {
    fixture.options.otlp = {
      enabled: true,
      metrics: true,
      logs: false,
      endpoint: 'http://collector.test',
      headers: {},
    };
    const session = await startSession();
    const output = await session.showTelemetry();
    expect(output).toContain('Metrics   http://');
    expect(output).toContain('Logs      off');
    expect(output).toContain('Content   off');
  });

  it('shows status, trace, file, export state and the totals of the spans written', async () => {
    vi.stubEnv(
      'TRACEPARENT',
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01',
    );
    const session = await startSession();
    await runOneTurn(session);
    const output = await session.showTelemetry();
    const spans = await writtenSpans();
    await session.fire('session_shutdown', { reason: 'quit' });

    expect(spans.map((s) => s.name.split(' ')[0]).toSorted()).toEqual([
      'chat',
      'execute_tool',
      'invoke_agent',
      'turn',
    ]);
    const file = join(
      fixture.stateDir,
      'extensions',
      'telemetry',
      'session-1.jsonl',
    );
    expect(output).toBe(
      [
        'Telemetry: on',
        'Trace     4bf92f3577b34da6a3ce929d0e0e4736 (linked to parent span 00f067aa0ba902b7)',
        `File      ${file}`,
        'Export    off',
        'Metrics   off',
        'Logs      off',
        'Content   off',
        'Session   1 run · 1 model call · 40 tokens in · 20 out · $0.5000 · 1 tool call',
        '',
      ].join('\n'),
    );
  });

  it.each(['user', 'project'])(
    'names the %s layer when it turned telemetry off, and writes no file',
    async (layer) => {
      fixture.options.enabled = false;
      fixture.sources = { enabled: layer };
      const session = await startSession();
      await runOneTurn(session);
      const output = await session.showTelemetry();
      await session.fire('session_shutdown', { reason: 'quit' });

      expect(output).toBe(
        `Telemetry: off (turned off in the ${layer} config)\n`,
      );
      expect(await readdir(fixture.stateDir)).toEqual([]);
    },
  );

  it('shows the export endpoint without its query string or header values', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 200 }));
    vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', 'x-env-token=env-secret');
    fixture.options.otlp = {
      enabled: true,
      metrics: true,
      logs: true,
      endpoint: 'https://collector.example?api_key=query-secret',
      headers: { authorization: 'Bearer header-secret' },
    };
    const session = await startSession();
    await runOneTurn(session);
    const output = await session.showTelemetry();
    await session.fire('session_shutdown', { reason: 'quit' });

    expect(output.split('\n')).toContain(
      'Export    https://collector.example/v1/traces · 0 spans sent, 0 dropped, 0 failed batches',
    );
    expect(output).not.toMatch(/secret|api_key|authorization|x-env-token/);
  });

  it('shows export off when otlp is disabled even though an endpoint is set', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 200 }));
    fixture.options.otlp = {
      enabled: false,
      metrics: true,
      logs: true,
      endpoint: 'https://collector.example',
      headers: {},
    };
    const session = await startSession();
    const output = await session.showTelemetry();
    await session.fire('session_shutdown', { reason: 'quit' });

    expect(output.split('\n')).toContain('Export    off');
  });
});

const TOOL_TEXT = 'file body';

function userMessage(content: unknown) {
  return { role: 'user', content, timestamp: 1 };
}

function assistantMessage(timestamp: number, content: Array<unknown>) {
  return { role: 'assistant', timestamp, content, ...RESPONSE };
}

async function runCalls(
  session: Session,
  user: unknown,
  toolText = TOOL_TEXT,
): Promise<void> {
  const { fire } = session;
  const first = assistantMessage(2, [
    { type: 'text', text: 'reading' },
    {
      type: 'toolCall',
      id: 'call-1',
      name: 'read',
      arguments: { path: 'a.txt' },
    },
  ]);
  const toolResult = {
    role: 'toolResult',
    toolCallId: 'call-1',
    toolName: 'read',
    content: [{ type: 'text', text: toolText }],
    isError: false,
    timestamp: 3,
  };
  await fire('agent_start');
  await fire('turn_start', { turnIndex: 0 });
  await fire('context', { messages: [user] });
  await fire('message_start', { message: { role: 'assistant' } });
  await fire('message_end', { message: first });
  await fire('tool_execution_start', {
    toolCallId: 'call-1',
    toolName: 'read',
    args: { path: 'a.txt' },
  });
  await fire('tool_execution_end', {
    toolCallId: 'call-1',
    toolName: 'read',
    isError: false,
    result: { content: toolResult.content },
  });
  await fire('context', { messages: [user, first, toolResult] });
  await fire('message_start', { message: { role: 'assistant' } });
  await fire('message_end', {
    message: assistantMessage(4, [{ type: 'text', text: 'done' }]),
  });
  await fire('turn_end', {
    outcome: 'completed',
    messageEntryId: 'e-2',
    toolResults: [],
    toolResultEntryIds: [],
  });
  await fire('agent_end', { messages: [] });
  await fire('session_shutdown', { reason: 'quit' });
}

describe('content events', () => {
  beforeEach(() => {
    vi.stubEnv('OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT', '');
  });

  afterEach(async () => {
    await rm(fixture.stateDir, { recursive: true, force: true });
    fixture.options.content = { capture: '', maxLength: 16_384 };
    vi.unstubAllEnvs();
  });

  it('writes one linked inference event per model call under EVENT_ONLY', async () => {
    fixture.options.content = { capture: 'EVENT_ONLY', maxLength: 16_384 };
    const session = await startSession();
    await runCalls(session, userMessage('read a.txt'));
    const spans = await writtenSpans();
    const chats = spans.filter((span) => span.name === 'chat claude-test');
    const tool = spans.find((span) => span.name === 'execute_tool read');
    for (const span of [...chats, tool]) {
      expect(span?.attributes).not.toHaveProperty('gen_ai.input.messages');
      expect(span?.attributes).not.toHaveProperty('gen_ai.tool.call.result');
    }
    const events = (
      await readFile(
        join(
          fixture.stateDir,
          'extensions',
          'telemetry',
          'session-1.logs.jsonl',
        ),
        'utf8',
      )
    )
      .trim()
      .split('\n')
      .map((line): LogRecord & { resource: unknown } => {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the file holds the log records the extension wrote
        return JSON.parse(line) as LogRecord & { resource: unknown };
      });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      traceId: chats[0]?.traceId,
      spanId: chats[0]?.spanId,
      eventName: 'gen_ai.client.inference.operation.details',
    });
    expect(events[1]).toMatchObject({
      traceId: chats[1]?.traceId,
      spanId: chats[1]?.spanId,
      attributes: {
        'gen_ai.input.messages': [
          {
            role: 'tool',
            parts: [
              {
                type: 'tool_call_response',
                id: 'call-1',
                response: TOOL_TEXT,
              },
            ],
          },
        ],
      },
    });
  });

  it('posts log records to the logs path with the DEBUG severity', async () => {
    const targets: Array<RequestInfo | URL> = [];
    const bodies: Array<unknown> = [];
    const sender = new OtlpExporter<LogRecord>({
      url: signalUrl('http://c', 'logs'),
      headers: {},
      encode: (batch) =>
        encodeLogs(
          batch,
          { 'service.name': 'agent', 'service.version': '1.0.0' },
          's',
        ),
      unit: 'records',
      onError: () => {},
      fetch: async (target, init) => {
        targets.push(target);
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 200 });
      },
    });
    sender.add(
      inferenceEvent(byName(recordTurn(), 'chat claude-test'), {
        'gen_ai.input.messages': [],
      }),
    );
    await sender.shutdown();
    expect(targets).toEqual(['http://c/v1/logs']);
    expect(bodies[0]).toMatchObject({
      resourceLogs: [
        {
          scopeLogs: [
            {
              logRecords: [
                {
                  severityNumber: 5,
                  severityText: 'DEBUG',
                  eventName: 'gen_ai.client.inference.operation.details',
                },
              ],
            },
          ],
        },
      ],
    });
  });
});

describe('content capture', () => {
  beforeEach(() => {
    vi.stubEnv('OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT', '');
  });

  afterEach(async () => {
    await rm(fixture.stateDir, { recursive: true, force: true });
    fixture.options.content = { capture: '', maxLength: 16_384 };
    vi.unstubAllEnvs();
  });

  it('records no content without opt-in', async () => {
    const session = await startSession();
    await runCalls(session, userMessage('read a.txt'));
    const spans = await writtenSpans();
    const contentKeys = spans.flatMap((span) =>
      Object.keys(span.attributes).filter((key) =>
        /^(gen_ai\.input|gen_ai\.output|gen_ai\.system_instructions|gen_ai\.tool\.call\.(arguments|result))/.test(
          key,
        ),
      ),
    );
    expect(contentKeys).toEqual([]);
  });

  it('records delta input, output and tool content on spans under SPAN_ONLY', async () => {
    fixture.options.content = { capture: 'SPAN_ONLY', maxLength: 16_384 };
    const session = await startSession();
    await runCalls(session, userMessage('read a.txt'));
    const spans = await writtenSpans();
    const [first, second] = spans.filter(
      (span) => span.name === 'chat claude-test',
    );
    expect(first?.attributes).toMatchObject({
      'pi.input.messages.scope': 'full',
      'gen_ai.input.messages': [
        { role: 'user', parts: [{ type: 'text', content: 'read a.txt' }] },
      ],
      'gen_ai.output.messages': [
        {
          role: 'assistant',
          parts: [
            { type: 'text', content: 'reading' },
            {
              type: 'tool_call',
              id: 'call-1',
              name: 'read',
              arguments: { path: 'a.txt' },
            },
          ],
        },
      ],
      'gen_ai.system_instructions': [
        { type: 'text', content: 'You are a test agent.' },
      ],
    });
    expect(second?.attributes).toMatchObject({
      'pi.input.messages.scope': 'since_previous',
      'gen_ai.input.messages': [
        {
          role: 'tool',
          parts: [
            {
              type: 'tool_call_response',
              id: 'call-1',
              response: TOOL_TEXT,
            },
          ],
        },
      ],
    });
    expect(second?.attributes).not.toHaveProperty('gen_ai.system_instructions');
    expect(
      spans.find((span) => span.name === 'execute_tool read')?.attributes,
    ).toMatchObject({
      'gen_ai.tool.call.arguments': { path: 'a.txt' },
      'gen_ai.tool.call.result': TOOL_TEXT,
    });
  });

  it('records an empty delta for a call with no new messages', async () => {
    fixture.options.content = { capture: 'SPAN_ONLY', maxLength: 16_384 };
    const session = await startSession();
    const user = userMessage('hello');
    const reply = assistantMessage(2, [{ type: 'text', text: 'hi' }]);
    await session.fire('agent_start');
    await session.fire('turn_start', { turnIndex: 0 });
    await session.fire('context', { messages: [user] });
    await session.fire('message_end', { message: reply });
    await session.fire('context', { messages: [user, reply] });
    await session.fire('message_end', {
      message: assistantMessage(3, [{ type: 'text', text: 'again' }]),
    });
    await session.fire('turn_end', {
      outcome: 'completed',
      messageEntryId: 'e-2',
      toolResults: [],
      toolResultEntryIds: [],
    });
    await session.fire('agent_end', { messages: [] });
    await session.fire('session_shutdown', { reason: 'quit' });
    const [, second] = (await writtenSpans()).filter(
      (span) => span.name === 'chat claude-test',
    );
    expect(second?.attributes).toMatchObject({
      'pi.input.messages.scope': 'since_previous',
      'gen_ai.input.messages': [],
    });
  });

  it('redacts captured content with the configured matcher, else the fallback', async () => {
    fixture.options.content = { capture: 'SPAN_ONLY', maxLength: 16_384 };
    const token = `ghp_${'a'.repeat(36)}`;
    const fallback = await startSession();
    await runCalls(fallback, userMessage(`token ${token}`));
    const fallbackPrompt = (await writtenSpans()).find(
      (span) => span.name === 'chat claude-test',
    )?.attributes['gen_ai.input.messages'];
    expect(JSON.stringify(fallbackPrompt)).toContain('[REDACTED:GitHub token]');
    expect(JSON.stringify(fallbackPrompt)).not.toContain(token);

    const configured = await startSession();
    configured.emit(MATCHER_EVENT, {
      redact: configuredRedact(
        [{ kind: 'ticket', pattern: String.raw`TCK-\d+` }],
        {},
      ).redact,
    });
    await runCalls(configured, userMessage('read a.txt'), 'TCK-7 done');
    const result = (await writtenSpans()).find(
      (span) => span.name === 'execute_tool read',
    )?.attributes['gen_ai.tool.call.result'];
    expect(result).toBe('[REDACTED:ticket] done');
  });

  it('caps long values and replaces images', async () => {
    fixture.options.content = { capture: 'SPAN_ONLY', maxLength: 10 };
    const session = await startSession();
    await runCalls(
      session,
      userMessage([
        { type: 'text', text: 'hi' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
      ]),
      'abcdefghijklmnopqrstuvwxy',
    );
    const spans = await writtenSpans();
    const [first] = spans.filter((span) => span.name === 'chat claude-test');
    expect(first?.attributes['gen_ai.input.messages']).toEqual([
      {
        role: 'user',
        parts: [
          { type: 'text', content: 'hi' },
          { type: 'text', content: '[image image/png]' },
        ],
      },
    ]);
    expect(
      spans.find((span) => span.name === 'execute_tool read')?.attributes[
        'gen_ai.tool.call.result'
      ],
    ).toBe('abcdefghij…[truncated 15 chars]');
  });
});

function span(
  name: string,
  attributes: Span['attributes'],
  endTime: number,
): Span {
  return {
    traceId: 't',
    spanId: name,
    name,
    kind: 'client',
    startTime: 0,
    endTime,
    error: false,
    attributes,
  };
}

function metric(
  data: ReadonlyArray<MetricData> | undefined,
  name: string,
): MetricData {
  const found = data?.find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`no metric ${name}`);
  }
  return found;
}

describe('metrics', () => {
  const chat = (input: number, cost: number): Span =>
    span(
      'chat claude-test',
      {
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': 'anthropic',
        'gen_ai.request.model': 'claude-test',
        'gen_ai.conversation.id': 'session-1',
        'gen_ai.usage.input_tokens': input,
        'pi.cost.total': cost,
      },
      12,
    );

  const tool = span(
    'execute_tool read',
    {
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'read',
      'gen_ai.conversation.id': 'session-1',
    },
    3,
  );

  it('aggregates spans into delta counters and histograms', () => {
    const aggregator = new MetricsAggregator(0);
    aggregator.record(chat(40, 0.5));
    aggregator.record(chat(60, 0.25));
    aggregator.record(tool);
    const data = aggregator.collect(1000);
    const input = metric(data, 'gen_ai.client.inference.usage.input_tokens');
    expect(input).toMatchObject({
      kind: 'sum',
      integer: true,
      points: [{ value: 100 }],
    });
    expect(metric(data, 'pi.client.inference.cost')).toMatchObject({
      kind: 'sum',
      unit: '{USD}',
      points: [{ value: 0.75 }],
    });
    expect(metric(data, 'gen_ai.execute_tool.duration')).toMatchObject({
      kind: 'histogram',
      points: [{ count: 1, counts: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }],
    });
    for (const candidate of data ?? []) {
      for (const point of candidate.points) {
        expect(point.attributes).not.toHaveProperty('gen_ai.conversation.id');
      }
    }
    expect(aggregator.collect(2000)).toBeUndefined();
  });

  it('splits the invoke_agent duration by Subagent definition', () => {
    const aggregator = new MetricsAggregator(0);
    aggregator.record(
      span(
        'invoke_agent agent',
        {
          'gen_ai.operation.name': 'invoke_agent',
          'gen_ai.agent.name': 'agent',
          'pi.subagent.definition': 'scout',
        },
        5,
      ),
    );
    const data = aggregator.collect(1000);
    expect(metric(data, 'gen_ai.client.invoke_agent.duration')).toMatchObject({
      points: [
        {
          attributes: {
            'gen_ai.agent.name': 'agent',
            'pi.subagent.definition': 'scout',
          },
        },
      ],
    });
  });

  it('exports metrics at shutdown for a session shorter than the interval', async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    const aggregator = new MetricsAggregator(0);
    aggregator.record(chat(40, 0.5));
    const reader = new MetricsReader({
      aggregator,
      encode: (data) =>
        encodeMetrics(
          data,
          {
            'service.name': 'agent',
            'service.version': '1.0.0',
            'service.instance.id': 'instance-1',
          },
          's',
        ),
      post: metricsPoster(
        signalUrl('http://c', 'metrics'),
        {},
        async (url, init) => {
          posts.push({
            url: String(url),
            body: JSON.parse(String(init?.body)),
          });
          return new Response(null, { status: 200 });
        },
      ),
      onError: () => {},
    });
    await reader.shutdown(AbortSignal.timeout(2000));
    expect(posts).toHaveLength(1);
    expect(posts[0]?.url).toBe('http://c/v1/metrics');
    expect(posts[0]?.body).toMatchObject({
      resourceMetrics: [
        {
          resource: {
            attributes: expect.arrayContaining([
              {
                key: 'service.instance.id',
                value: { stringValue: 'instance-1' },
              },
            ]),
          },
          scopeMetrics: [
            {
              metrics: expect.arrayContaining([
                expect.objectContaining({
                  name: 'gen_ai.client.inference.usage.input_tokens',
                  sum: expect.objectContaining({ aggregationTemporality: 1 }),
                }),
              ]),
            },
          ],
        },
      ],
    });
  });
});
