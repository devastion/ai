# Telemetry extension (`packages/telemetry`)

Records **Telemetry** (see `GLOSSARY.md`): metadata about an Agent's sessions, runs, turns, model calls and tool
calls, for the user who runs the agent. Two sinks: local JSONL (always) and OTLP/HTTP JSON traces (optional).

## Decisions

| #   | Decision                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------- |
| Q1  | Audience: the user running the agent, for personal insight and debugging. No collection from others.       |
| Q2  | Sinks: local JSONL always; OTLP export optional.                                                           |
| Q3  | Metadata only. No prompts, tool arguments, tool results or model output.                                   |
| Q4  | On by default (`enabled: true`).                                                                           |
| Q5  | In `defaults.extensions`: every agent ships it.                                                            |
| Q6  | Package `telemetry`; glossary term **Telemetry**.                                                          |
| Q7  | OTLP exporter written by hand over `fetch` (OTLP/JSON is stable, spec commit a1902b6). No new dependency.  |
| Q8  | OTLP is off until an endpoint is set (option or `OTEL_EXPORTER_OTLP_ENDPOINT`).                            |
| Q9  | Tighten-only via `mergeProject`: a project can disable recording or export, never set endpoint or headers. |
| Q10 | Endpoint and headers also read from `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_HEADERS`; options win. |
| Q11 | OTLP traces only. Spans: session → agent run → turn → model call / tool call.                              |
| Q12 | Attributes follow OTel GenAI semconv (`gen_ai.*`, status Development) plus `pi.*`; same names in JSONL.   |
| Q13 | One JSONL file per session under `getStateDir()/extensions/telemetry/`; `retentionDays` default 30, 0 = keep. |
| Q14 | Subagent trace propagation (`TRACEPARENT`) is a follow-up. v1: child sessions record unlinked traces.     |
| Q15 | No `/telemetry` command in v1.                                                                             |
| Q16 | Tests approved: unit tests in `packages/telemetry/tests/`, e2e suite `tools/harness/test/telemetry.e2e.ts`. |
| Q17 | OTLP batching: every 5 s or at 512 spans; one retry with backoff; bounded queue 2048, drop on overflow; one `ctx.ui.notify` per session on failure; never blocks the agent; JSONL unaffected. |
| Q18 | `session_shutdown` flushes OTLP, waiting at most 2 s.                                                      |
| Q19 | Resource: `service.name` = `APP_NAME`, `service.version`; the same fields in JSONL records.                |

## Options (`src/config.ts`)

| Option             | Default | Tighten-only rule for project layer       |
| ------------------ | ------- | ----------------------------------------- |
| `enabled`          | `true`  | project may only set `false`              |
| `retentionDays`    | `30`    | user layer only                           |
| `otlp.enabled`     | `true`  | project may only set `false`              |
| `otlp.endpoint`    | `""`    | user layer only (project value ignored)   |
| `otlp.headers`     | `{}`    | user layer only (project value ignored)   |

`otlp.enabled` with an empty endpoint (and no env var) exports nothing.

## Event mapping (Pi extension events)

| Span / record   | Start                  | End                    | Attributes                                                         |
| --------------- | ---------------------- | ---------------------- | ------------------------------------------------------------------ |
| session         | `session_start`        | `session_shutdown`     | `pi.session.id`, `service.*`                                       |
| agent run       | `agent_start`          | `agent_end`            | `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name`, `pi.run.stop_reason`   |
| turn            | `turn_start`           | `turn_end`             | `pi.turn.index`, `pi.turn.outcome`                                 |
| model call      | `message_start` (assistant) | `message_end` (assistant) | `gen_ai.request.model`, `gen_ai.provider.name`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, cache tokens, `pi.cost.total`, `gen_ai.response.finish_reasons`, error type |
| tool call       | `tool_execution_start` | `tool_execution_end`   | `gen_ai.operation.name=execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.id`, `pi.tool.is_error`, `pi.tool.duration_ms` |

Exact field availability is checked against the installed Pi types during implementation; any gap is reported, not
invented.

## Acceptance criteria

1. With no configuration, one mock-model turn with a tool call writes one JSONL file for the session under
   `getStateDir()/extensions/telemetry/`, holding session, run, turn, model-call and tool-call records with correct
   parent ids, token and cost fields.
2. The JSONL contains no prompt text, tool arguments, tool output or model output.
3. `enabled: false` writes nothing.
4. A project `extensions.json` that sets `otlp.endpoint` or `otlp.headers` has no effect; one that sets
   `enabled: false` disables recording.
5. With an endpoint set, spans are POSTed as OTLP/JSON to `<endpoint>/v1/traces` with the configured headers and
   correct parent/child span ids; an unreachable endpoint produces one notification and no delay to the agent.
6. Files older than `retentionDays` are deleted at startup; `0` deletes nothing.
7. `vp run check`, `vp test`, `.agents/skills/build-and-verify/scripts/run.sh` and
   `vp run @devastion/harness#test:e2e` pass.

## Follow-ups (out of scope)

- `TRACEPARENT` propagation into subagents (touches `packages/subagents`).
- `/telemetry` command.
- Optional content capture (off by default).
- OTLP metrics and logs.
