# Telemetry

Telemetry has two parts. Both are in `packages/telemetry/` and are wired into Pi through
the `analytics` extension (`apps/pi/extensions/analytics.ts`).

1. **Local store.** Records model requests, compactions, tool calls and subagent runs in a
   SQLite database on your machine. `/stats` reads it.
2. **OpenTelemetry export.** Sends traces and metrics to an OTLP endpoint, such
   as the local collector in `packages/telemetry/collector.yaml`.

Telemetry is on by default. Set `PI_TELEMETRY=0` to turn it off.

## Local store

The database is `telemetry.sqlite` in `$XDG_DATA_HOME/pi/`. When `XDG_DATA_HOME`
is unset, it is `~/.local/share/pi/`.

The store records four operations:

| Operation                                       | Recorded as     | Source                          |
| ----------------------------------------------- | --------------- | ------------------------------- |
| model call (`pi.model.generate`)                | `model.request` | `packages/telemetry/session.ts` |
| tool call (`pi.tool.execute`)                   | `tool`          | `packages/telemetry/session.ts` |
| compaction (`pi.session.compact`)               | `compaction`    | `packages/telemetry/session.ts` |
| subagent dispatch (`harness.subagent.dispatch`) | `subagent`      | `packages/telemetry/session.ts` |

Model calls that extensions make themselves (`/btw`, `predict` and `/commit`)
are recorded as `model.request` too, through `traceModel` in
`apps/pi/lib/model.ts`.

A `subagent` row sums the child's reported assistant usage, successful compactions and appended usage records, including records received during cancellation. Dispatch totals survive a failed parent ledger append. Compactions without model identity count toward dispatch totals but not the per-model ledger. The parent task cost metric covers its own model requests and compactions, not child dispatches.

The parent drains child work before closing telemetry. The child process
runs with `PI_TELEMETRY_STORE=0`, so it writes no rows of its own and its usage
is counted once. As a result, `/stats cache` and `/stats friction` do not see a
child's individual model requests or tool errors. Commands the child runs inherit
`PI_TELEMETRY_STORE=0` and `TRACEPARENT`, so a nested `pi` also skips the store.

The `runs` table records each operation with its outcome and cost. Two columns
matter for reports:

- `cost_source`: `estimated` or `provider_reported`.
- `failure_category`: set for failed tool calls. Categories are `edit mismatch`,
  `command unavailable`, `missing path`, `permission denied`, `timeout`,
  `nonzero exit` and `other`.

### `/stats`

| Command                 | Shows                                            |
| ----------------------- | ------------------------------------------------ |
| `/stats`                | Summary, recent operations and cost.             |
| `/stats cache [30d]`    | Cache reads and writes reported by the provider. |
| `/stats friction [30d]` | Operation counts.                                |
| `/stats friction audit` | The last 30 days compared with the 30 before.    |

Arguments need a trusted project. `/runs` shows the current session's operations
as a timeline.

## OpenTelemetry

`packages/telemetry/sdk.ts` sets up the OpenTelemetry Node SDK. Export is configured with
the standard `OTEL_*` variables.

| Variable                                             | Default        | Effect                                       |
| ---------------------------------------------------- | -------------- | -------------------------------------------- |
| `PI_TELEMETRY`                                       | `1`            | `0` disables telemetry.                      |
| `OTEL_SDK_DISABLED`                                  | unset          | Standard switch that disables the SDK.       |
| `OTEL_CONFIG_FILE`                                   | unset          | Path to an OpenTelemetry configuration file. |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                        | unset          | Base OTLP endpoint.                          |
| `OTEL_EXPORTER_OTLP_<SIGNAL>_ENDPOINT`               | unset          | Endpoint for `TRACES` or `METRICS`.          |
| `OTEL_EXPORTER_OTLP_PROTOCOL` / `_<SIGNAL>_PROTOCOL` | unset          | Protocol, such as `grpc` or `http/protobuf`. |
| `OTEL_SERVICE_NAME`                                  | set by the SDK | Service name on exported data.               |

Export is flushed on shutdown, with a 1.5 second cap.

Subagent children continue the parent's trace. The runner passes the dispatch
span's context to the child in `TRACEPARENT` and `TRACESTATE`, the
OpenTelemetry environment carrier, and the child's spans nest under
`harness.subagent.dispatch`. A Pi process started with `TRACEPARENT` set does
the same. The dispatch span records the child's totals as
`pi.subagent.cost.usd` and `pi.subagent.usage.total_tokens`, not `pi.cost.usd`,
because the child's own model spans in the same trace already carry that.

| Variable             | Default | Effect                                                 |
| -------------------- | ------- | ------------------------------------------------------ |
| `PI_TELEMETRY_STORE` | `1`     | `0` stops writing to the local store. Set on children. |
| `TRACEPARENT`        | unset   | W3C trace context to continue. Set on children.        |

### Local collector

`packages/telemetry/collector.yaml` is an OpenTelemetry Collector config that listens on
`127.0.0.1:4317` (gRPC) and `127.0.0.1:4318` (HTTP). It sends traces and metrics
to the `debug` exporter, which prints them. Run it with the Collector binary and
point `OTEL_EXPORTER_OTLP_ENDPOINT` at it.

Skill evaluations use the OpenTelemetry export but do not write to the local store.

## Public API

`packages/telemetry/index.ts` exports:

- `initializeTelemetry`, `flushTelemetry`, `shutdownTelemetry`, `telemetryEnabled`
- `attachPiTelemetry`, which connects Pi session events to spans
- `startSubagent`, `withSpan`, `withSpanAsync`, for manual spans
- the types `Operation`, `Outcome` and `Telemetry`

`Operation` lists some names with no producer in this repository, such as
`harness.memory.retrieve`, `harness.permission.check` and
`harness.safety.check`. Do not expect data for them.

## Modules

| File                                                 | Role                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------- |
| `index.ts`                                           | Public exports                                                  |
| `sdk.ts`                                             | SDK setup, environment gate and export                          |
| `store.ts`                                           | SQLite store and location                                       |
| `session.ts`                                         | Maps Pi events to recorded operations                           |
| `pi-adapter.ts`                                      | Connects Pi sessions to telemetry                               |
| `tracing.ts`                                         | Span helpers and the `Operation` type                           |
| `metrics.ts`, `model.ts`, `usage.ts`, `subagents.ts` | Metric definitions, model names, token usage and subagent spans |
| `collector.yaml`                                     | Local OpenTelemetry Collector config                            |
