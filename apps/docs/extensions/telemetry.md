# @devastion/telemetry

Records **Telemetry**: metadata about the agent's sessions, runs, turns, model calls and tool calls, for the user who
runs it. Spans go to a local JSONL file per session and, when an endpoint is set, to an OTLP/HTTP collector as traces.
Compiled into the agents that list `telemetry` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; spans: `src/recorder.ts`; files: `src/files.ts`; OTLP: `src/otlp.ts`; project rule:
  `src/merge.ts`.
- Options: `src/config.ts`, key `telemetry` in `extensions.json`. They are read when a session starts, so a change
  takes effect in the next session.

## What is recorded

Metadata only: never prompts, tool arguments, tool output or model output.

| Span                   | From → to                                               | Attributes                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session`              | `session_start` → `session_shutdown`                    | `gen_ai.conversation.id` and `pi.session.id` (the session id), `pi.session.start_reason`, `pi.session.end_reason`                                                                                                 |
| `invoke_agent <agent>` | `agent_start` → `agent_end`                             | `gen_ai.operation.name`, `gen_ai.agent.name`, `pi.run.stop_reason`                                                                                                                                                |
| `turn`                 | `turn_start` → `turn_end`                               | `pi.turn.index`, `pi.turn.outcome`                                                                                                                                                                                |
| `chat <model>`         | the assistant message's `message_start` → `message_end` | `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.response.finish_reasons`, `gen_ai.usage.*` (input includes cache tokens), `pi.cost.total`, `pi.cost.from_provider`, `error.type` |
| `execute_tool <tool>`  | `tool_execution_start` → `tool_execution_end`           | `gen_ai.tool.name`, `gen_ai.tool.call.id`, `pi.tool.duration_ms`, `pi.tool.is_error`, `error.type`                                                                                                                |

Spans nest session → run → turn → model and tool calls; a tool called by another tool nests under it. Names follow
the OpenTelemetry GenAI semantic conventions, which are still at Development status and may change; `pi.*` covers what
they do not. Every record carries the resource `service.name` (the agent's name) and `service.version`.

A **Subagent** runs in its own session and file, but its spans join the parent's trace: its `session` span is a child
of the parent's `execute_tool subagent` span that started it, and parallel Subagents of one call are siblings under
that span.

## Linking to a parent trace

A session started with a valid `TRACEPARENT` in its environment (W3C Trace Context,
`00-<32 hex trace id>-<16 hex span id>-<2 hex flags>`) joins that trace: every span carries its trace id, and the
`session` span's parent is its span id. A traced CI job or script can link the sessions it starts this way. An absent or
invalid value (another version, wrong lengths, non-hex, all-zero ids) is ignored and the session starts a new trace.
`TRACESTATE` is not read.

## Local files

One file per session, `<state dir>/extensions/telemetry/<session id>.jsonl`, one finished span per line. A span is
written when it ends, so a session that crashes has no `session` line. Files last written more than `retentionDays`
ago are deleted when a session starts.

```sh
jq -s 'map(select(.name | startswith("chat"))) | map(.attributes["pi.cost.total"]) | add' <file>
```

## OTLP export

Off until an endpoint is set: `otlp.endpoint` in the user `extensions.json`, else `OTEL_EXPORTER_OTLP_ENDPOINT`.
Traces are POSTed as OTLP/JSON to the endpoint with `/v1/traces` added to its path, keeping any query string
(`https://collector.example?key=x` posts to `https://collector.example/v1/traces?key=x`). Headers come from
`OTEL_EXPORTER_OTLP_HEADERS` (`key=value,key2=value2`, values URL-encoded) and `otlp.headers`, which wins; keep tokens
in the environment variable.

Spans are sent in batches every 5 s or at 512 spans. A failed batch is retried once after 1 s, then dropped; at most
2048 spans wait, and later ones are dropped. The first failure in a session shows one warning. Export never delays the
agent, and the local file is written either way. At session end the queue is flushed for at most 2 s.

## `/telemetry`

Shows, for the current session, whether Telemetry is recording, its trace id, the local file, the export state and
what the session has used so far. It is read-only: options are read when a session starts.

```
Telemetry: on
Trace     4bf92f3577b34da6a3ce929d0e0e4736 (linked to parent span 00f067aa0ba902b7)
File      <state dir>/extensions/telemetry/<session id>.jsonl
Export    https://collector.example/v1/traces · 42 spans sent, 0 dropped, 0 failed batches
Session   3 runs · 11 model calls · 48,210 tokens in · 3,904 out · $0.1832 · 27 tool calls
```

- **Trace**: `linked to parent span` appears only when the session joined a parent trace through `TRACEPARENT`.
- **Export**: `off` without an endpoint or when `otlp.enabled` is false. The URL is the one traces are posted to, shown
  without its query string or credentials, and headers are never shown. Dropped counts spans dropped because the queue
  was full or their batch failed after the retry; failed batches counts those batches.
- **Session**: totals of the spans written so far in this session: input tokens include cache tokens, as
  `gen_ai.usage.input_tokens` counts them, and the cost sums `pi.cost.total`. Older files are not read.
- With `enabled: false` it shows one line, `Telemetry: off (turned off in the <layer> config)`, naming the config
  layer (bundled, user or project) that turned it off.

It opens in a scrollable view, the one-line off state included; without one it is a notification, and in print mode it
goes to stdout.

## Project files

A trusted project's `extensions.json` can only turn Telemetry off: `enabled: false` or `otlp.enabled: false`. It
cannot set `otlp.endpoint`, `otlp.headers` or `retentionDays`, so a project cannot send your session data to its own
collector.

<!--@include: ../.vitepress/options/telemetry.md-->
