# Telemetry extension (`packages/telemetry`): content, metrics and logs

The v1 spec and the first follow-ups (linked Subagent traces, `/telemetry`) are implemented. This spec covers the two
follow-ups still open: optional content capture, and OTLP metrics and logs.

Calls marked **(agent's call)** were made by the agent while writing this spec and can be revisited.

## Intent

The user runs the agents and sends Telemetry to their own collector for three jobs:

- **Debugging:** a trace shows that a tool failed or a run went wrong, but not what the model saw, said or did. The
  user needs that content, either in the collector or one step away in the local transcript.
- **Tracking spend:** tokens and cost are already on `chat` spans, but traces are usually kept briefly and sometimes
  sampled, so long-range spend from traces is unreliable. Metrics give spend totals that do not depend on trace
  retention.
- **Optimizing:** cache hit rates, tokens per call, model and tool latency, and tool error rates, charted over time.

## Goals

1. Link every span to the local Pi transcript it came from.
2. Optional content capture on spans, on log events, or both, off by default, following the OpenTelemetry GenAI content
   capture setting.
3. OTLP log export, carrying the content events.
4. OTLP metric export: token, cost and duration metrics under the GenAI convention names.

## Non-goals

- Uploading content to external storage (`*_ref` attributes).
- `gen_ai.tool.definitions` (large, and the same in every call of a session) **(agent's call)**.
- Streaming metrics (`time_to_first_chunk`, `time_per_output_chunk`).
- Logs other than the content event, for example agent warnings or extension errors **(agent's call)**.
- Per-signal endpoints (`OTEL_EXPORTER_OTLP_{TRACES,METRICS,LOGS}_ENDPOINT`). All three signals use the one base
  endpoint **(agent's call)**.
- An in-session toggle. Options are still read at session start; `/telemetry` stays read-only.
- New dependencies, including the OpenTelemetry SDK. The existing hand-written OTLP/JSON encoding is extended.

## Anti-goals (failure even if it works)

- Content leaves the machine without an explicit user opt-in, or a project file turns capture on.
- A secret that redact recognises appears in captured content.
- Telemetry delays or breaks the agent (export blocking a turn, an exception in a hook).
- Telemetry volume grows with the square of session length.

## Constraints

- Repo hard rules: no code comments, options only through `defineExtensionConfig`, user directories only through the
  resolvers, packages imported only through their `exports`, `src/config.ts` imports nothing from Pi.
- Every new option is tighten-only in a project file (`src/merge.ts`).
- Sources: the GenAI conventions now live in
  [open-telemetry/semantic-conventions-genai](https://github.com/open-telemetry/semantic-conventions-genai)
  (`docs/gen-ai/gen-ai-spans.md` "Content capture configuration", `client-inference.md`, `execute-tool.md`,
  `client-invoke-agent.md`, `gen-ai-token-metrics.md`). All of it is at Development status and may change.

## Approaches considered

Content capture:

1. **Link spans to the local transcript.** Almost free and carries no secret risk, but it works only on the machine
   that ran the session.
2. **Content on spans.** Visible in the trace view. Volume grows with the history unless only the new messages are
   recorded.
3. **Content in log events.** Retention and access are separate from traces, and this also delivers OTLP logs. A
   second exporter is needed.

Metrics:

- **A. Native OTLP metrics** from the extension.
- **B. Collector spanmetrics** only (docs, no code). Cost needs custom setup, and metrics depend on traces reaching the
  collector.

**Picked by the user: 1 + 2 + 3 + A.** Option 1 helps on the user's own machine. The capture setting decides whether
content goes on spans (2), log events (3) or both. Metrics are native (A).

## Design

### 1. Transcript link (always on, metadata only)

- `session` span: `pi.session.file`, the path of the Pi session file (`ctx.sessionManager.getSessionFile()`). The
  attribute is absent for an in-memory session (`--no-session`).
- `chat` and `execute_tool` spans: `pi.session.entry_id`, the id of the session entry for that assistant message or
  tool result. If the entry id is not known when the span closes, the builder picks the closest reliable key (for
  example the message timestamp) and documents it.
- A path is metadata, so it is recorded whatever the capture setting, and exported like every other attribute
  **(agent's call)**.

### 2. Capture setting

- Option `content.capture`: `''` (default), `NO_CONTENT`, `SPAN_ONLY`, `EVENT_ONLY` or `SPAN_AND_EVENT`. `''` means
  use `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` (case-insensitive), else `NO_CONTENT`. An unknown value in the
  environment means `NO_CONTENT`. This mirrors `otlp.endpoint` versus `OTEL_EXPORTER_OTLP_ENDPOINT`.
- A project file can only set `NO_CONTENT`. It cannot turn capture on or choose a signal.
- Content also goes into the local JSONL files when capture is on: spans with their content attributes, and events in
  a separate file (section 4). The local files sit next to the Pi transcript, which already holds the same content.

### 3. What is captured

The four attributes the conventions allow on `chat` spans and the inference event, plus the two allowed on
`execute_tool` spans:

| Attribute                    | Where                                    | Value                                                                                                                                                    |
| ---------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gen_ai.system_instructions` | `chat` span, inference event             | The system prompt, on the session's first model call and on any call where it changed since the last one recorded                                        |
| `gen_ai.input.messages`      | `chat` span, inference event             | Messages new since the previous model call of this session (see below)                                                                                    |
| `gen_ai.output.messages`     | `chat` span, inference event             | The assistant message: text and tool calls; thinking is left out **(agent's call)**                                                                     |
| `gen_ai.tool.call.arguments` | `execute_tool` span (span signals only)  | The tool's arguments                                                                                                                                     |
| `gen_ai.tool.call.result`    | `execute_tool` span (span signals only)  | The result content as the model receives it (after redact's `tool_result` handling); images replaced by a placeholder naming their MIME type             |

- **Delta input.** The conventions define `gen_ai.input.messages` as the whole history. Recording that on every call
  grows volume with the square of session length (anti-goal), so this records only the messages added since the
  previous call of the same session. The first call, and the first call after compaction or a `/tree` navigation,
  records the full context. Each `chat` span and inference event carries `pi.input.messages.scope`: `full` or
  `since_previous` **(agent's call)**. After compaction it also sets `gen_ai.conversation.compacted`. The messages come
  from the `context` hook (the conversation as it is sent, without system messages).
- **Format:** the conventions' JSON message schema (`role`, `parts` with `text`, `tool_call`, `tool_call_response`),
  encoded as an OTLP `AnyValue` (kvlist/array) on export and as plain JSON in the local file.
- **EVENT_ONLY and tools.** The conventions define no event that carries tool arguments or results, and forbid content
  attributes on signals that do not reference them. Under `EVENT_ONLY`, tool content therefore appears only inside the
  next call's `gen_ai.input.messages` (`tool_call_response` parts), never as tool attributes.
- **Redaction (not configurable).** Every captured string goes through a redact matcher before it is recorded,
  including user prompts, which redact otherwise only scrubs in the outgoing request. The matcher includes the user's
  own redact `patterns` (user decision):
  - **Contract.** On `session_start` and whenever its options change, `redact` emits `redact:matcher` on `pi.events`
    with `{ redact: (text: string) => string }`. The matcher is built from its configured patterns, including those a
    project added, whether or not redact's `enabled` is on. Telemetry keeps the latest one. Each package defines the
    channel name as a constant, as with `telemetry:tool-span`.
  - **Fallback.** Until a matcher arrives, or when redact is not compiled into the agent, telemetry uses the built-in
    formats plus the environment-variable values, from a new `packages/redact` export (for example `./matcher`, built
    from `createRedact`, `BUILTIN_SECRETS` and `envSecrets`). Telemetry never records content unredacted.
  - **Why not read redact's options directly:** `defineExtensionConfig` keeps one entry per name
    (`packages/config/src/extension.ts`), so a second definition of `redact` from telemetry would cut redact off from
    its own option changes.
- **Size cap.** Option `content.maxLength` (default 16384 characters) caps each captured string (one message part, one
  argument value, one result). A cut value ends with `…[truncated <n> chars]`. JSON structure is kept. A project can
  only lower it.

### 4. Logs

- With an events signal on (`EVENT_ONLY` or `SPAN_AND_EVENT`), each model call emits one
  `gen_ai.client.inference.operation.details` log record: severity `DEBUG` (5), the `chat` span's trace and span ids,
  the span's required and recommended attributes (`gen_ai.operation.name`, `gen_ai.provider.name`,
  `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.conversation.id`, finish reasons, usage), plus the content
  attributes above.
- Export: OTLP/JSON POST to `<endpoint>/v1/logs`, same headers, batching, retry, queue cap and shutdown flush as
  traces. Logs get their own queue and counts.
- Local: one record per line in `<state dir>/extensions/telemetry/<session id>.logs.jsonl`, deleted by the same
  retention rule **(agent's call)**.
- Option `otlp.logs` (default `true`), tighten-only. With no events signal on, nothing is logged.

### 5. Metrics

Recorded from the same hooks that close spans, independent of the capture setting:

| Metric                                                  | Instrument | Unit      | From                         |
| ------------------------------------------------------- | ---------- | --------- | ---------------------------- |
| `gen_ai.client.inference.usage.input_tokens`            | Counter    | `{token}` | each `chat` span (incl. cache) |
| `gen_ai.client.inference.usage.output_tokens`           | Counter    | `{token}` | each `chat` span             |
| `gen_ai.client.inference.usage.cache_read.input_tokens` | Counter    | `{token}` | each `chat` span             |
| `gen_ai.client.inference.usage.cache_write.input_tokens`| Counter    | `{token}` | each `chat` span             |
| `gen_ai.client.inference.usage.reasoning.output_tokens` | Counter    | `{token}` | each `chat` span             |
| `pi.client.inference.cost`                              | Counter    | `{USD}`   | `pi.cost.total`              |
| `gen_ai.client.inference.duration`                      | Histogram  | `s`       | `chat` span duration         |
| `gen_ai.execute_tool.duration`                          | Histogram  | `s`       | `execute_tool` span duration |
| `gen_ai.client.invoke_agent.duration`                   | Histogram  | `s`       | `invoke_agent` span duration |

- Attributes: the conventions' required and recommended ones for each metric (`gen_ai.operation.name`,
  `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.tool.name`, `error.type`). Never
  session, conversation, tool call or trace ids (cardinality). Histogram buckets: the conventions' recommended
  boundaries.
- **Temporality: delta.** Each session is its own short process, so cumulative series would restart with every session.
  Delta needs no state across sessions. Backends that want cumulative (Prometheus) need the collector's
  `deltatocumulative` processor; the docs say so.
- Export: OTLP/JSON POST to `<endpoint>/v1/metrics` every 60 s and at session end (inside the existing 2 s shutdown
  budget), skipping empty intervals. A failed export is retried once, then dropped, like traces.
- Resource: the existing `service.name` and `service.version`, plus `service.instance.id` (one random id per process)
  so that delta points from parallel sessions are not merged as duplicates **(agent's call)**.
- No local metrics file: the spans in the JSONL file already hold every value **(agent's call)**.
- Option `otlp.metrics` (default `true`), tighten-only.

### 6. Options (`src/config.ts`)

| Option               | Default | Project file                    |
| -------------------- | ------- | ------------------------------- |
| `content.capture`    | `''`    | may only set `NO_CONTENT`       |
| `content.maxLength`  | `16384` | may only lower it               |
| `otlp.metrics`       | `true`  | may only set `false`            |
| `otlp.logs`          | `true`  | may only set `false`            |

`otlp.enabled: false` still turns off all export. The existing `enabled: false` turns off everything, the transcript
link included.

### 7. `/telemetry`

- The Export line gains per-signal counts: traces, metrics and logs, each with sent, dropped and failed. Signals that
  are off read `off`.
- A new `Content` line shows the effective capture setting and where it came from (option, environment variable or
  default).

## Acceptance criteria

1. The `session` span carries `pi.session.file` for a session with a file and omits it with `--no-session`; `chat` and
   `execute_tool` spans carry `pi.session.entry_id` matching the transcript entry.
2. With no option and no environment variable, no span, event or file contains any content attribute.
3. `content.capture` and `OTEL_INSTRUMENTATION_GENAI_CAPTURE_CONTENT` select the signals as the table in section 2
   says; the option wins; an unknown environment value means `NO_CONTENT`.
4. A project file cannot turn capture on, choose a signal, raise `content.maxLength`, or turn `otlp.metrics` or
   `otlp.logs` on.
5. `gen_ai.input.messages` holds only the messages since the previous call, with `pi.input.messages.scope`
   `since_previous`; the first call and the first after compaction hold the full context with scope `full`.
6. A secret in a user prompt, a tool argument, a tool result and an assistant reply is replaced by redact's marker in
   every captured attribute and event. A secret matching only a user redact `pattern` is replaced too. Without redact
   compiled in, the built-in formats and environment values are still replaced.
7. A captured value longer than `content.maxLength` is cut and ends with the truncation marker.
8. Under `EVENT_ONLY`, `execute_tool` spans carry no tool content; the tool result appears in the next inference
   event's input messages.
9. Inference events are linked to their `chat` span (trace id and span id) and exported to `/v1/logs`; local events go
   to `<session id>.logs.jsonl`.
10. Metrics: one session with two model calls and one tool call exports counters and histograms whose sums match the
    spans, with delta temporality, no session or trace id attributes, and a `service.instance.id` resource attribute.
11. Export failures for any signal never delay a turn; each signal warns once per session.
12. `/telemetry` shows per-signal export counts and the effective capture setting.
13. Docs: `apps/docs/extensions/telemetry.md` covers the transcript link, content capture (with the volume and secret
    warnings), logs, metrics (with the delta note and a collector example), the new options and the redact dependency;
    `apps/docs/extensions/redact.md` names the new export and the `redact:matcher` event; the internals page records
    the event contract.

## Left to the builder

- Module split inside `packages/telemetry/src/` (for example `content.ts`, `metrics.ts`, `logs.ts`, and a shared
  batching exporter extracted from `otlp.ts`).
- How the delta input is computed from the `context` hook (message identity, compaction and `/tree` detection).
- How `pi.session.entry_id` is found (see section 1).
- Test cases: they need the user's approval before they are written (AGENTS.md, Tests).

## Resolved questions

1. The user's own redact `patterns` apply to captured content (through `redact:matcher`).
2. The 16384-character cap per value is the default.
