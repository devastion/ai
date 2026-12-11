# 01 Telemetry honours an inbound TRACEPARENT

Status: done (merged d53b808)
Blocked by: none
Spec: `.temp/telemetry/spec.md`, section 1 (Inbound context); acceptance criteria 1 and 2.

## Scope

- `packages/telemetry/src/recorder.ts`: the `Recorder` takes an optional parent context (trace id, parent span id); the
  `session` span gets that parent and every span that trace id.
- A pure parser for the W3C `traceparent` value (version `00`, 32/16/2 hex, non-zero ids); invalid input is `undefined`.
- `packages/telemetry/src/index.ts`: read `process.env.TRACEPARENT` on `session_start` and pass the parsed context.

## Tests (approved before work starts)

- Parser: accepts a valid value; rejects wrong version, wrong lengths, non-hex, all-zero trace id, all-zero span id.
- Recorder: with a parent context, all spans carry its trace id and the `session` span's `parentSpanId` is its span id;
  without one, a new trace id and no parent on `session`.

## Done when

`vp run check` and `vp test` pass.
