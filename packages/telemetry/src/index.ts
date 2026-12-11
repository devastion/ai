import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { scrollView } from '@devastion/ui/views';
import { defaultRedact, MATCHER_EVENT } from '@devastion/redact/matcher';
import type { MatcherPayload, Redact } from '@devastion/redact/matcher';
import {
  APP_NAME,
  convertToLlm,
  getStateDir,
  VERSION,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  MessageEndEvent,
} from '@earendil-works/pi-coding-agent';
import type { JsonObject } from '@devastion/config';
import { CAPTURE_ENV, resolveCapture } from './capture.ts';
import type { Capture } from './capture.ts';
import { name, schema } from './config.ts';
import {
  cleanArguments,
  InputTracker,
  systemInstructions,
  toMessages,
  toolResultText,
} from './content.ts';
import type { ContentOptions, InputDelta } from './content.ts';
import {
  appendRecord,
  appendSpan,
  deleteOldFiles,
  logsFile,
  sessionFile,
} from './files.ts';
import { encodeLogs, inferenceEvent } from './logs.ts';
import type { LogRecord } from './logs.ts';
import {
  encodeMetrics,
  MetricsAggregator,
  MetricsReader,
  metricsPoster,
} from './metrics.ts';
import { tightenProject } from './merge.ts';
import {
  encodeTraces,
  OtlpExporter,
  parseHeaders,
  SHUTDOWN_FLUSH_MS,
  signalUrl,
} from './otlp.ts';
import type { Resource } from './otlp.ts';
import { Recorder } from './recorder.ts';
import type { Attributes, Span } from './recorder.ts';
import { offLines, recordingLines, withoutQuery } from './status.ts';
import { formatTraceparent, parseTraceparent } from './traceparent.ts';

const TOOL_SPAN = 'telemetry:tool-span';
const SUBAGENT_ENV = `${APP_NAME.toUpperCase()}_SUBAGENT`;
const INSTANCE_ID = randomUUID();

interface PendingInput {
  messages: Array<JsonObject>;
  scope: InputDelta['scope'];
  compacted: boolean;
  system: Array<JsonObject> | undefined;
}

function isMatcherPayload(data: unknown): data is MatcherPayload {
  return (
    typeof data === 'object' &&
    data !== null &&
    'redact' in data &&
    typeof data.redact === 'function'
  );
}

function report(ctx: ExtensionContext, message: string): void {
  if (ctx.hasUI) {
    ctx.ui.notify(message, 'warning');
  } else {
    process.stderr.write(`warning: ${message}\n`);
  }
}

function once(
  ctx: ExtensionContext,
  prefix: string,
): (message: string) => void {
  let reported = false;
  return (message) => {
    if (!reported) {
      reported = true;
      report(ctx, `${prefix}: ${message}`);
    }
  };
}

async function showStatus(
  ctx: ExtensionCommandContext,
  lines: Array<string>,
): Promise<void> {
  if (!ctx.hasUI) {
    process.stdout.write(`${lines.join('\n')}\n`);
    return;
  }
  const [title = '', ...rest] = lines;
  await scrollView(ctx, { title, text: rest.join('\n') });
}

export default function telemetry(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, {
    name,
    schema,
    mergeProject: tightenProject,
  });
  let recorder: Recorder | undefined;
  let exporter: OtlpExporter | undefined;
  let logExporter: OtlpExporter<LogRecord> | undefined;
  let metricsReader: MetricsReader | undefined;
  let eventContent = new Map<string, Attributes>();
  let statusLines: (() => Array<string>) | undefined;
  let redact: Redact = defaultRedact(process.env);
  let capture: Capture | undefined;
  let inputs = new InputTracker();
  let sentSystemPrompt: string | undefined;
  let pendingInput: PendingInput | undefined;

  const contentOptions = (): ContentOptions => ({
    redact: () => redact,
    maxLength: config.get().content.maxLength,
  });
  const contentRecorded = (): boolean =>
    capture?.spans === true || capture?.events === true;
  const spanContent = (): boolean => capture?.spans === true;

  pi.events.on(MATCHER_EVENT, (data) => {
    if (isMatcherPayload(data)) {
      redact = data.redact;
    }
  });

  pi.on('session_start', (event, ctx) => {
    const options = config.get();
    if (!options.enabled) {
      const turnedOffIn = config.sources().enabled;
      statusLines = () => offLines(turnedOffIn);
      return;
    }
    const dir = join(getStateDir(), 'extensions', name);
    const sessionId = ctx.sessionManager.getSessionId();
    const file = sessionFile(dir, sessionId);
    const resource: Resource = {
      'service.name': APP_NAME,
      'service.version': VERSION,
      'service.instance.id': INSTANCE_ID,
    };
    const logsPath = logsFile(dir, sessionId);
    const fileError = once(ctx, `Telemetry could not write ${file}`);
    const logsError = once(ctx, `Telemetry could not write ${logsPath}`);
    const scopeName = `${APP_NAME}/${name}`;
    void deleteOldFiles(dir, options.retentionDays).catch((error: unknown) => {
      report(ctx, `Telemetry could not delete old files: ${String(error)}`);
    });

    const endpoint =
      options.otlp.endpoint || process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '';
    const headers = {
      ...parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
      ...options.otlp.headers,
    };
    let exporting: { exporter: OtlpExporter; shownUrl: string } | undefined;
    if (options.otlp.enabled && endpoint !== '') {
      const url = signalUrl(endpoint, 'traces');
      exporting = {
        exporter: new OtlpExporter({
          url,
          headers,
          encode: (batch: ReadonlyArray<Span>) =>
            encodeTraces(batch, resource, scopeName),
          onError: once(ctx, `Telemetry export to ${endpoint} failed`),
        }),
        shownUrl: withoutQuery(url),
      };
    }
    const sink = exporting?.exporter;
    exporter = sink;
    logExporter =
      options.otlp.enabled && options.otlp.logs && endpoint !== ''
        ? new OtlpExporter<LogRecord>({
            url: signalUrl(endpoint, 'logs'),
            headers,
            encode: (batch) => encodeLogs(batch, resource, scopeName),
            unit: 'records',
            onError: once(ctx, `Telemetry log export to ${endpoint} failed`),
          })
        : undefined;
    const aggregator =
      options.otlp.enabled && options.otlp.metrics && endpoint !== ''
        ? new MetricsAggregator(Date.now())
        : undefined;
    metricsReader =
      aggregator &&
      new MetricsReader({
        aggregator,
        encode: (data) => encodeMetrics(data, resource, scopeName),
        post: metricsPoster(signalUrl(endpoint, 'metrics'), headers, fetch),
        onError: once(ctx, `Telemetry metrics export to ${endpoint} failed`),
      });
    eventContent = new Map();
    const emitEvent = (span: Span): void => {
      const content = eventContent.get(span.spanId);
      if (content === undefined) {
        return;
      }
      eventContent.delete(span.spanId);
      const record = inferenceEvent(span, content);
      try {
        appendRecord(logsPath, record, resource);
      } catch (error) {
        logsError(error instanceof Error ? error.message : String(error));
      }
      logExporter?.add(record);
    };
    const sessionRecorder = new Recorder(
      sessionId,
      (span) => {
        try {
          appendSpan(file, span, resource);
        } catch (error) {
          fileError(error instanceof Error ? error.message : String(error));
        }
        sink?.add(span);
        emitEvent(span);
      },
      parseTraceparent(process.env.TRACEPARENT),
      Date.now,
      (span) => {
        aggregator?.record(span);
      },
    );
    recorder = sessionRecorder;
    const sessionCapture = resolveCapture(
      options.content.capture,
      process.env[CAPTURE_ENV],
    );
    capture = sessionCapture;
    inputs = new InputTracker();
    sentSystemPrompt = undefined;
    pendingInput = undefined;
    recorder.sessionStart(
      event.reason,
      ctx.sessionManager.getSessionFile(),
      process.env[SUBAGENT_ENV],
    );
    const metricsExport = metricsReader;
    const logsExport = logExporter;
    statusLines = () =>
      recordingLines({
        trace: sessionRecorder.trace,
        file,
        export: exporting && {
          url: exporting.shownUrl,
          counts: exporting.exporter.counts(),
        },
        metrics: metricsExport && {
          url: withoutQuery(signalUrl(endpoint, 'metrics')),
          counts: metricsExport.counts(),
        },
        logs: logsExport && {
          url: withoutQuery(signalUrl(endpoint, 'logs')),
          counts: logsExport.counts(),
        },
        capture: sessionCapture,
        totals: sessionRecorder.totals(),
      });
  });

  pi.registerCommand(name, {
    description:
      'Show whether Telemetry is recording, its trace, file, export and session totals',
    handler: async (_args, ctx) => {
      await showStatus(ctx, statusLines?.() ?? offLines(undefined));
    },
  });

  pi.on('agent_start', () => {
    recorder?.agentStart(APP_NAME);
  });

  pi.on('agent_end', (event) => {
    const last = event.messages.findLast((m) => m.role === 'assistant');
    recorder?.agentEnd(
      last?.role === 'assistant' ? last.stopReason : undefined,
    );
  });

  pi.on('turn_start', (event) => {
    recorder?.turnStart(event.turnIndex, event.timestamp);
  });

  pi.on('turn_end', (event) => {
    recorder?.turnEnd(event.outcome, {
      message: event.messageEntryId,
      toolResults: Object.fromEntries(
        event.toolResults.map((result, index) => [
          result.toolCallId,
          event.toolResultEntryIds[index],
        ]),
      ),
    });
  });

  pi.on('context', (event, ctx) => {
    if (!contentRecorded()) {
      return;
    }
    const delta = inputs.next(event.messages);
    const prompt = ctx.getSystemPrompt();
    pendingInput = {
      messages: toMessages(convertToLlm(delta.messages), contentOptions()),
      scope: delta.scope,
      compacted: delta.compacted,
      system:
        prompt === sentSystemPrompt
          ? undefined
          : systemInstructions(prompt, contentOptions()),
    };
    sentSystemPrompt = prompt;
  });

  pi.on('session_compact', () => {
    inputs.reset(true);
  });

  pi.on('session_tree', () => {
    inputs.reset(false);
  });

  pi.on('message_start', (event) => {
    if (event.message.role === 'assistant') {
      recorder?.modelStart();
    }
  });

  pi.on('message_end', (event) => {
    if (event.message.role === 'assistant') {
      const content = chatContent(event.message);
      const spanId = recorder?.modelResponse(
        event.message,
        spanContent() ? content : {},
      );
      if (spanId !== undefined && capture?.events === true) {
        eventContent.set(spanId, content);
      }
    }
  });

  function chatContent(message: MessageEndEvent['message']): Attributes {
    const input = pendingInput;
    pendingInput = undefined;
    if (input === undefined) {
      return {};
    }
    inputs.recordOutput();
    return {
      'gen_ai.input.messages': input.messages,
      'gen_ai.output.messages': toMessages(
        convertToLlm([message]),
        contentOptions(),
      ),
      'pi.input.messages.scope': input.scope,
      ...(input.system !== undefined && {
        'gen_ai.system_instructions': input.system,
      }),
      ...(input.compacted && { 'gen_ai.conversation.compacted': true }),
    };
  }

  pi.on('tool_execution_start', (event) => {
    if (!recorder) {
      return;
    }
    const content: Attributes = spanContent()
      ? {
          'gen_ai.tool.call.arguments': cleanArguments(
            event.args,
            contentOptions(),
          ),
        }
      : {};
    const spanId = recorder.toolStart(
      event.toolCallId,
      event.toolName,
      event.parentToolCallId,
      content,
    );
    pi.events.emit(TOOL_SPAN, {
      toolCallId: event.toolCallId,
      traceparent: formatTraceparent(recorder.trace.traceId, spanId),
    });
  });

  pi.on('tool_execution_end', (event) => {
    const result = spanContent()
      ? toolResultText(event.result, contentOptions())
      : undefined;
    recorder?.toolEnd(
      event.toolCallId,
      event.isError,
      event.durationMs,
      result === undefined ? {} : { 'gen_ai.tool.call.result': result },
    );
  });

  pi.on('session_shutdown', async (event) => {
    recorder?.sessionEnd(event.reason);
    recorder = undefined;
    const pending = exporter;
    exporter = undefined;
    const pendingLogs = logExporter;
    logExporter = undefined;
    const pendingMetrics = metricsReader;
    metricsReader = undefined;
    await Promise.all([
      pending?.shutdown(),
      pendingLogs?.shutdown(),
      pendingMetrics?.shutdown(AbortSignal.timeout(SHUTDOWN_FLUSH_MS)),
    ]);
  });
}
