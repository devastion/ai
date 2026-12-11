# Telemetry extension (`packages/telemetry`): follow-ups

The spec is implemented and every acceptance criterion has a test. Out of scope for v1:

- `TRACEPARENT` propagation into subagents (touches `packages/subagents`).
- `/telemetry` command.
- Optional content capture (off by default).
- OTLP metrics and logs.
