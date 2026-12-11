# 02 Telemetry publishes each tool span's traceparent

Status: done (merged db27f64)
Blocked by: 01
Spec: `.temp/telemetry/spec.md`, section 1 (Publishing the tool span, Contract); acceptance criterion 3.

## Scope

- When an `execute_tool` span opens, emit `telemetry:tool-span` on `pi.events` with
  `{ toolCallId, traceparent: '00-<trace id>-<tool span id>-01' }`. The channel name is a constant in the telemetry
  package; nothing imports it from elsewhere.
- The recorder exposes what the emitter needs (trace id and the tool span id) without leaking its internals.

## Tests (approved before work starts)

- On `tool_execution_start`, one `telemetry:tool-span` event with the call's id and a `traceparent` whose trace id is
  the session's and whose span id is the `execute_tool` span's id written to the file.
- No event when telemetry is disabled.

## Done when

`vp run check` and `vp test` pass.
