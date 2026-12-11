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

A **Subagent** runs in its own session and records its own trace, not linked to the parent's.

## Local files

One file per session, `<state dir>/extensions/telemetry/<session id>.jsonl`, one finished span per line. A span is
written when it ends, so a session that crashes has no `session` line. Files last written more than `retentionDays`
ago are deleted when a session starts.

```sh
jq -s 'map(select(.name | startswith("chat"))) | map(.attributes["pi.cost.total"]) | add' <file>
```

## OTLP export

Off until an endpoint is set: `otlp.endpoint` in the user `extensions.json`, else `OTEL_EXPORTER_OTLP_ENDPOINT`.
Traces are POSTed as OTLP/JSON to `<endpoint>/v1/traces`. Headers come from `OTEL_EXPORTER_OTLP_HEADERS`
(`key=value,key2=value2`, values URL-encoded) and `otlp.headers`, which wins; keep tokens in the environment variable.

Spans are sent in batches every 5 s or at 512 spans. A failed batch is retried once after 1 s, then dropped; at most
2048 spans wait, and later ones are dropped. The first failure in a session shows one warning. Export never delays the
agent, and the local file is written either way. At session end the queue is flushed for at most 2 s.

## Project files

A trusted project's `extensions.json` can only turn Telemetry off: `enabled: false` or `otlp.enabled: false`. It
cannot set `otlp.endpoint`, `otlp.headers` or `retentionDays`, so a project cannot send your session data to its own
collector.

<!--@include: ../.vitepress/options/telemetry.md-->
