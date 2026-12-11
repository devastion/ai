import { join } from 'node:path';
import { defineExtensionConfig } from '@devastion/config/extension';
import { scrollView } from '@devastion/ui/views';
import {
  APP_NAME,
  getStateDir,
  VERSION,
} from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { appendSpan, deleteOldFiles, sessionFile } from './files.ts';
import { tightenProject } from './merge.ts';
import { OtlpExporter, parseHeaders, tracesUrl } from './otlp.ts';
import type { Resource } from './otlp.ts';
import { Recorder } from './recorder.ts';
import { offLines, recordingLines, withoutQuery } from './status.ts';
import { formatTraceparent, parseTraceparent } from './traceparent.ts';

const TOOL_SPAN = 'telemetry:tool-span';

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
  let statusLines: (() => Array<string>) | undefined;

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
    };
    const fileError = once(ctx, `Telemetry could not write ${file}`);
    void deleteOldFiles(dir, options.retentionDays).catch((error: unknown) => {
      report(ctx, `Telemetry could not delete old files: ${String(error)}`);
    });

    const endpoint =
      options.otlp.endpoint || process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '';
    let exporting: { exporter: OtlpExporter; shownUrl: string } | undefined;
    if (options.otlp.enabled && endpoint !== '') {
      const url = tracesUrl(endpoint);
      exporting = {
        exporter: new OtlpExporter({
          url,
          headers: {
            ...parseHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS),
            ...options.otlp.headers,
          },
          resource,
          scopeName: `${APP_NAME}/${name}`,
          onError: once(ctx, `Telemetry export to ${endpoint} failed`),
        }),
        shownUrl: withoutQuery(url),
      };
    }
    const sink = exporting?.exporter;
    exporter = sink;
    const sessionRecorder = new Recorder(
      sessionId,
      (span) => {
        try {
          appendSpan(file, span, resource);
        } catch (error) {
          fileError(error instanceof Error ? error.message : String(error));
        }
        sink?.add(span);
      },
      parseTraceparent(process.env.TRACEPARENT),
    );
    recorder = sessionRecorder;
    recorder.sessionStart(event.reason, ctx.sessionManager.getSessionFile());
    statusLines = () =>
      recordingLines({
        trace: sessionRecorder.trace,
        file,
        export: exporting && {
          url: exporting.shownUrl,
          counts: exporting.exporter.counts(),
        },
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

  pi.on('message_start', (event) => {
    if (event.message.role === 'assistant') {
      recorder?.modelStart();
    }
  });

  pi.on('message_end', (event) => {
    if (event.message.role === 'assistant') {
      recorder?.modelResponse(event.message);
    }
  });

  pi.on('tool_execution_start', (event) => {
    if (!recorder) {
      return;
    }
    const spanId = recorder.toolStart(
      event.toolCallId,
      event.toolName,
      event.parentToolCallId,
    );
    pi.events.emit(TOOL_SPAN, {
      toolCallId: event.toolCallId,
      traceparent: formatTraceparent(recorder.trace.traceId, spanId),
    });
  });

  pi.on('tool_execution_end', (event) => {
    recorder?.toolEnd(event.toolCallId, event.isError, event.durationMs);
  });

  pi.on('session_shutdown', async (event) => {
    recorder?.sessionEnd(event.reason);
    recorder = undefined;
    const pending = exporter;
    exporter = undefined;
    await pending?.shutdown();
  });
}
