# @devastion/telemetry

Records **Telemetry**: metadata about the agent's sessions, runs, turns, model calls and tool calls, for the user who
runs it. Spans go to a local JSONL file per session and, when an endpoint is set, to an OTLP/HTTP collector as traces,
with metrics and, when content capture is on, log events. Compiled into the agents that list `telemetry` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; spans: `src/recorder.ts`; files: `src/files.ts`; OTLP: `src/otlp.ts`; project rule:
  `src/merge.ts`.
- Options: `src/config.ts`, key `telemetry` in `extensions.json`. They are read when a session starts, so a change
  takes effect in the next session.

## What is recorded

Metadata only, unless content capture is on (see [Content capture](#content-capture)).

| Span                   | From → to                                               | Attributes                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session`              | `session_start` → `session_shutdown`                    | `gen_ai.conversation.id` and `pi.session.id` (the session id), `pi.session.start_reason`, `pi.session.end_reason`, `pi.session.file` (the transcript file, when the session has one), `pi.subagent.definition`    |
| `invoke_agent <agent>` | `agent_start` → `agent_end`                             | `gen_ai.operation.name`, `gen_ai.agent.name`, `pi.run.stop_reason`, `pi.subagent.definition`                                                                                                                      |
| `turn`                 | `turn_start` → `turn_end`                               | `pi.turn.index`, `pi.turn.outcome`                                                                                                                                                                                |
| `chat <model>`         | the assistant message's `message_start` → `message_end` | `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.response.finish_reasons`, `gen_ai.usage.*` (input includes cache tokens), `pi.cost.total`, `pi.cost.from_provider`, `error.type` |
| `execute_tool <tool>`  | `tool_execution_start` → `tool_execution_end`           | `gen_ai.tool.name`, `gen_ai.tool.call.id`, `pi.tool.duration_ms`, `pi.tool.is_error`, `error.type`                                                                                                                |

The `invoke_agent`, `chat` and `execute_tool` spans also carry `gen_ai.conversation.id`, and `chat` and `execute_tool`
carry `gen_ai.operation.name`.

Each `chat` span also carries `pi.session.entry_id` (the transcript entry of its message) and each `turn` span the
entry of its message and tool results, so a trace can be matched to the session transcript. Spans nest session → run →
turn → model and tool calls; a tool called by another tool nests under it. Names follow
the OpenTelemetry GenAI semantic conventions, which are still at Development status and may change; `pi.*` covers what
they do not. Every record carries the resource `service.name` (the agent's name) and `service.version`.

A **Subagent** runs in its own session and file, but its spans join the parent's trace: its `session` span is a child
of the parent's `execute_tool subagent` span that started it, and parallel Subagents of one call are siblings under
that span. Its `session` and `invoke_agent` spans carry `pi.subagent.definition`, the name of the definition it ran,
read from the `<NAME>_SUBAGENT` variable the [Subagents](./subagents.md) extension sets; a session that is not a
Subagent has no such attribute.

## Content capture

Off by default. Telemetry then records only the metadata above. `content.capture` sets what is recorded:

| Value            | Span attributes on `chat` and `execute_tool` | Log events         |
| ---------------- | -------------------------------------------- | ------------------ |
| `''` (default)   | none                                         | none               |
| `NO_CONTENT`     | none                                         | none               |
| `SPAN_ONLY`      | content on spans                             | none               |
| `EVENT_ONLY`     | none (the content is in the events)          | one per model call |
| `SPAN_AND_EVENT` | content on spans                             | one per model call |

When `content.capture` is empty, the environment variable `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` (the
OpenTelemetry name, case-insensitive) decides. An unknown value means `NO_CONTENT`.

What is captured, when a capture setting includes spans or events:

- **Model calls** (`chat`): `gen_ai.input.messages`, `gen_ai.output.messages` (text and tool calls; thinking is left
  out), `gen_ai.system_instructions` (on the session's first call and whenever the prompt changed), and
  `pi.input.messages.scope`. After a compaction or a tree change, `gen_ai.conversation.compacted` is set.
- **Tool calls** (`execute_tool`, span signals only): the arguments and the result as the model receives it. Images are
  replaced by a placeholder naming their MIME type. Tool definitions are not recorded.
- **Log events**: one record per model call, named `gen_ai.client.inference.operation.details`, with the same content
  as the `chat` span and the copied span attributes, linked to that span by trace and span id.

Input is recorded as a delta, which departs from the conventions. Each model call records only the messages new since
the previous call of the session (`pi.input.messages.scope` is `since_previous`), not the whole history, because the
conventions' full history grows with every call. The first call of a session, and the first after a compaction or
tree change, record the full input (`full`). To rebuild a conversation, read the events in order and append each
delta.

Redaction is always on for captured content. It uses the patterns configured in [redact](./redact.md), when redact is
loaded, and its built-in secret patterns otherwise. A redacted value is replaced by a `[REDACTED:<kind>]` marker, but
pattern matching is not a guarantee: content can still hold data no pattern recognises.

Each text value is cut at `content.maxLength` characters (default 16384), with a `…[truncated N chars]` marker. The
limit applies per message part, per tool argument string and per tool result text part.

Captured content is written to the local files as well, and it can be large: it includes your prompts, your files'
contents and the model's replies. Keep the setting off where the files or the collector should not hold it.

A project's `extensions.json` can only set `content.capture` to `NO_CONTENT`, and can only lower `content.maxLength`.

## Linking to a parent trace

A session started with a valid `TRACEPARENT` in its environment (W3C Trace Context,
`00-<32 hex trace id>-<16 hex span id>-<2 hex flags>`) joins that trace: every span carries its trace id, and the
`session` span's parent is its span id. A traced CI job or script can link the sessions it starts this way. An absent or
invalid value (another version, wrong lengths, non-hex, all-zero ids) is ignored and the session starts a new trace.
`TRACESTATE` is not read.

## Local files

One file per session, `<state dir>/extensions/telemetry/<session id>.jsonl`, one finished span per line. A span is
written when it ends, so a session that crashes has no `session` line. When content events are captured, their records
go to `<session id>.logs.jsonl` in the same directory. Files last written more than `retentionDays` ago are deleted
when a session starts.

```sh
jq -s 'map(select(.name | startswith("chat"))) | map(.attributes["pi.cost.total"]) | add' <file>
```

## OTLP export

Off until an endpoint is set: `otlp.endpoint` in the user `extensions.json`, else `OTEL_EXPORTER_OTLP_ENDPOINT`.
Each signal is POSTed as OTLP/JSON to the endpoint with its path added: `/v1/traces` for spans, `/v1/metrics` for
[metrics](#metrics) and `/v1/logs` for content events. The path is added to the endpoint's own path, keeping any query
string (`https://collector.example?key=x` posts traces to `https://collector.example/v1/traces?key=x`). Headers come
from `OTEL_EXPORTER_OTLP_HEADERS` (`key=value,key2=value2`, values URL-encoded) and `otlp.headers`, which wins; keep
tokens in the environment variable.

`otlp.enabled: false` turns off all OTLP export. `otlp.metrics` and `otlp.logs` (both on by default) turn off just those
two signals. Logs
are sent only when content capture includes events.

Spans are sent in batches every 5 s or at 512 spans. A failed batch is retried once after 1 s, then dropped; at most
2048 spans wait, and later ones are dropped. The first failure of each signal in a session shows one warning. Export
never delays the agent, and the local files are written either way. At session end the queues are flushed for at most
2 s.

## Metrics

Counters and histograms, computed from the same spans as the traces:

| Metric                                                   | Instrument | Unit      | From                           |
| -------------------------------------------------------- | ---------- | --------- | ------------------------------ |
| `gen_ai.client.inference.usage.input_tokens`             | Counter    | `{token}` | each `chat` span (incl. cache) |
| `gen_ai.client.inference.usage.output_tokens`            | Counter    | `{token}` | each `chat` span               |
| `gen_ai.client.inference.usage.cache_read.input_tokens`  | Counter    | `{token}` | each `chat` span               |
| `gen_ai.client.inference.usage.cache_write.input_tokens` | Counter    | `{token}` | each `chat` span               |
| `gen_ai.client.inference.usage.reasoning.output_tokens`  | Counter    | `{token}` | each `chat` span               |
| `pi.client.inference.cost`                               | Counter    | `{USD}`   | `pi.cost.total`                |
| `gen_ai.client.inference.duration`                       | Histogram  | `s`       | `chat` span duration           |
| `gen_ai.execute_tool.duration`                           | Histogram  | `s`       | `execute_tool` span duration   |
| `gen_ai.client.invoke_agent.duration`                    | Histogram  | `s`       | `invoke_agent` span duration   |

Attributes are the model and provider (`gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`), the
tool name, the agent name, `pi.subagent.definition` on `gen_ai.client.invoke_agent.duration` of a Subagent, and `error.type` when
set. Session, conversation, tool call and trace ids are never attributes,
so the series count stays small.

Temporality is **delta**: each point holds what happened since the previous export. Each session is its own short
process, so cumulative series would restart with every session. A backend that expects cumulative data (Prometheus, for
one) needs the collector's `deltatocumulative` processor, which the contrib distribution ships:

```yaml
receivers:
  otlp:
    protocols:
      http:
processors:
  deltatocumulative: {}
  batch: {}
exporters:
  prometheus:
    endpoint: 0.0.0.0:8889
service:
  pipelines:
    metrics:
      receivers: [otlp]
      processors: [deltatocumulative, batch]
      exporters: [prometheus]
```

Metrics are exported every 60 s and at session end, skipping intervals with nothing recorded. They are not written to a
local file; the span file holds the same values.

Every record of every signal carries `service.instance.id`, one random id per process, so the points of parallel
sessions stay apart.

## `/telemetry`

Shows, for the current session, whether Telemetry is recording, its trace id, the local file, the export state of each
signal, the content capture setting and what the session has used so far. It is read-only: options are read when a session starts.

```
Telemetry: on
Trace     4bf92f3577b34da6a3ce929d0e0e4736 (linked to parent span 00f067aa0ba902b7)
File      <state dir>/extensions/telemetry/<session id>.jsonl
Export    https://collector.example/v1/traces · 42 spans sent, 0 dropped, 0 failed batches
Metrics   https://collector.example/v1/metrics · 3 points sent, 0 dropped, 0 failed batches
Logs      off
Content   off
Session   3 runs · 11 model calls · 48,210 tokens in · 3,904 out · $0.1832 · 27 tool calls
```

- **Trace**: `linked to parent span` appears only when the session joined a parent trace through `TRACEPARENT`.
- **Export**: `off` without an endpoint or when `otlp.enabled` is false. The URL is the one traces are posted to, shown
  without its query string or credentials, and headers are never shown. Dropped counts spans dropped because the queue
  was full or their batch failed after the retry; failed batches counts those batches.
- **Metrics** and **Logs**: the same as Export, for their signal; `off` when that signal is switched off or has no
  endpoint. Logs count records.
- **Content**: the capture setting in effect, and where it came from: `(from the option)` or
  `(from OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT)`. `off` means no content is recorded.
- **Session**: totals of the spans written so far in this session: input tokens include cache tokens, as
  `gen_ai.usage.input_tokens` counts them, and the cost sums `pi.cost.total`. Older files are not read.
- With `enabled: false` it shows one line, `Telemetry: off (turned off in the <layer> config)`, naming the config
  layer (bundled, user or project) that turned it off.

It opens in a scrollable view, the one-line off state included; without one it is a notification, and in print mode it
goes to stdout.

## Project files

A trusted project's `extensions.json` can only turn Telemetry off: `enabled: false`, `otlp.enabled: false`,
`otlp.metrics: false` or `otlp.logs: false`. It can set `content.capture` only to `NO_CONTENT`, and `content.maxLength`
only lower. It cannot set `otlp.endpoint`, `otlp.headers` or `retentionDays`, so a project cannot send your session data
to its own collector.

<!--@include: ../.vitepress/options/telemetry.md-->
