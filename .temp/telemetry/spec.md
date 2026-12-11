# Telemetry extension (`packages/telemetry`): open items

The spec is implemented and every acceptance criterion has a test. What remains:

## Differences from the agreed event mapping (to decide: change the code or accept)

The extension's docs page (`apps/docs/extensions/telemetry.md`) describes the code as it is.

- Model-call span starts at the turn start, not at the assistant's `message_start`.
- The session id is recorded as `gen_ai.conversation.id`, not `pi.session.id`.
- Tool errors are recorded as `error.type` and the span's error status, not `pi.tool.is_error`.

## Follow-ups (out of scope for v1)

- `TRACEPARENT` propagation into subagents (touches `packages/subagents`).
- `/telemetry` command.
- Optional content capture (off by default).
- OTLP metrics and logs.
