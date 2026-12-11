# 04 /telemetry command

Status: done (merged 4d6b953)
Blocked by: 02 (same files: recorder.ts, index.ts)
Spec: `.temp/telemetry/spec.md`, section 2; acceptance criteria 7 to 11.

## Scope

- Recorder keeps session totals from the spans it closes (runs, model calls, input and output tokens, cost, tool
  calls) and exposes the trace id and the inbound parent span id.
- `OtlpExporter` (`src/otlp.ts`) counts spans sent, spans dropped and failed batches.
- Register `/telemetry`: render the view in the spec with `scrollView` from `@devastion/ui/views` (add the dependency
  as a workspace dependency the way other extensions do), `notify` without a UI. Off state names the layer from
  `config.sources().enabled` (or `otlp.enabled` for export).
- Endpoint shown without query string; headers never shown.
- `apps/docs/extensions/telemetry.md`: a `/telemetry` section.

## Tests (approved before work starts)

- Output with telemetry on: status, trace id, file path, export state, and totals matching the spans written.
- Off via the user layer and via the project layer: the off line names the layer.
- Export line: `off` without an endpoint; endpoint shown without query string and without header values.
- Exporter counts: sent, dropped (queue full, after retry) and failed batches.

## Done when

`vp run check` and `vp test` pass.
