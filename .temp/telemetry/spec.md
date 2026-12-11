# Telemetry extension (`packages/telemetry`): follow-ups

The v1 spec is implemented and every acceptance criterion has a test. This spec covers two follow-ups: linked
Subagent traces and a `/telemetry` command. Still out of scope: optional content capture, OTLP metrics and logs.

Design picked by the agent (the user opted out of the questions); each call is marked so it can be revisited.

## 1. Linked Subagent traces

### Intent

A Subagent records its own trace today, unlinked (`apps/docs/extensions/telemetry.md`). A user looking at a session in
a collector or the JSONL file cannot see what a Subagent did or what it cost inside the parent's trace. After this
change, a Subagent's spans are part of the parent's trace, under the `execute_tool subagent` span that started it.

### Design

- **Inbound context.** On `session_start`, telemetry reads `TRACEPARENT` from the environment (W3C Trace Context,
  `00-<32 hex trace id>-<16 hex span id>-<2 hex flags>`, as the OpenTelemetry environment-carrier convention defines).
  When it is valid, the session's trace id is the inbound trace id and the `session` span's `parentSpanId` is the inbound
  span id. An absent or invalid value (wrong version, wrong lengths, non-hex, all-zero ids) is ignored and a new trace
  starts, as today. This also links a session started by any traced parent process, such as a CI job.
- **Publishing the tool span.** When telemetry opens an `execute_tool` span, it emits `telemetry:tool-span` on
  `pi.events` with `{ toolCallId: string, traceparent: string }` (`traceparent` = `00-<trace id>-<tool span id>-01`).
  Agent's call: it publishes for every tool, not only `subagent`, so telemetry knows nothing about subagents.
- **Using it in subagents.** `subagents` listens on `telemetry:tool-span`, keeps the latest `traceparent` per
  `toolCallId`, and drops the entry when that tool call's execution ends. When it starts a child for a tool call, the
  child's environment gets `TRACEPARENT` set to that value. Every child of one call (parallel `tasks`) gets the same
  value, so they are siblings under the tool span. When no value is known (telemetry off or not compiled in), the child
  environment has no `TRACEPARENT` and no `TRACESTATE`, even if the parent inherited them: the child must not attach to
  the parent's own parent. Agent's call.
- **Contract.** The channel name and payload above are the whole interface. Neither package imports the other; each
  defines the channel name as a constant, as `plan-mode` and `todo` do with `plan:approved`. Each works without the
  other.
- `TRACESTATE` is not read or written (non-goal).

### Acceptance criteria

1. With a valid `TRACEPARENT`, every span of the session carries the inbound trace id, and the `session` span's
   `parentSpanId` is the inbound span id.
2. With an absent or invalid `TRACEPARENT`, the session gets a new random trace id and the `session` span has no parent.
3. Opening an `execute_tool` span emits `telemetry:tool-span` with that call's id and a `traceparent` naming the
   session's trace id and that span's id.
4. A child started for a tool call whose `traceparent` was published has `TRACEPARENT` set to it; a child started
   without one has neither `TRACEPARENT` nor `TRACESTATE`.
5. End to end, with the built agent and the mock model: a parent that calls the `subagent` tool and the child it starts
   write spans with one trace id, and the child's `session` span's parent is the parent's `execute_tool subagent` span.
6. Docs: `telemetry.md` (Subagent sentence, inbound `TRACEPARENT`), `subagents.md` (Environment), and an internals note
   on the event contract.

## 2. `/telemetry` command

### Intent

Telemetry runs silently. A user has no way to see, from inside a session, whether it is recording, where the file is,
whether export works, or what the session has used so far. `/telemetry` answers those questions. Agent's call: a
read-only status view, no subcommands and no toggling (options are read at session start, and a project may only
tighten them, so an in-session toggle would contradict both).

### Design

`/telemetry` shows, in the UI kit's `scrollView` (or `notify` without a UI; stdout in print mode, like other commands):

```
Telemetry: on
Trace     4bf92f3577b34da6a3ce929d0e0e4736 (linked to parent span 00f067aa0ba902b7)
File      ~/.local/state/<agent>/extensions/telemetry/<session id>.jsonl
Export    https://collector.example/v1/traces · 42 spans sent, 0 dropped, 0 failed batches
Session   3 runs · 11 model calls · 48,210 tokens in · 3,904 out · $0.1832 · 27 tool calls
```

- **Off:** one line saying telemetry is off and whether the user or the project config turned it off.
- **Export:** `off` when no endpoint is set. The endpoint is shown without its query string; headers are never shown.
- **Trace:** the `linked to parent span` part appears only with a valid inbound `TRACEPARENT`.
- **Session totals** come from the spans the recorder has closed in this session: runs, model calls, input tokens
  (including cache, as `gen_ai.usage.input_tokens` counts them), output tokens, `pi.cost.total` summed, tool calls.
- Counts are for the current session only; nothing is read back from older files.

### Acceptance criteria

7. `/telemetry` in a session with telemetry on shows status, trace id, file path, export state and session totals that
   match the spans written so far.
8. With `enabled: false`, it shows that telemetry is off and which layer turned it off; no file is created.
9. The export line never contains header values or the endpoint's query string; with no endpoint it reads `off`.
10. The export counts reflect spans sent, spans dropped (queue full or after the retry) and failed batches.
11. Docs: `telemetry.md` gains a `/telemetry` section.

## Constraints

- Repo hard rules apply: no comments in code, options only through `defineExtensionConfig`, user dirs only through the
  resolvers, packages import each other only through their `exports`.
- No new dependencies.
- Metadata only: nothing added here records prompts, arguments or output.
