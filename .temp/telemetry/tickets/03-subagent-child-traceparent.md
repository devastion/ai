# 03 Subagents pass the tool span's traceparent to the child

Status: done (merged b03965a)
Blocked by: none (the event contract is fixed in the spec)
Spec: `.temp/telemetry/spec.md`, section 1 (Using it in subagents, Contract); acceptance criterion 4.

## Scope

- `packages/subagents`: listen on `telemetry:tool-span` (own constant), keep the latest `traceparent` per `toolCallId`,
  drop it on that call's `tool_execution_end`.
- `execute` uses its `toolCallId` (currently ignored) to look up the value; every child of the call gets
  `TRACEPARENT` set to it.
- `childEnv` (or the code that builds the child env) removes inherited `TRACEPARENT` and `TRACESTATE` when no value is
  known.

## Tests (approved before work starts)

- With a published `traceparent` for the call, each child's env has `TRACEPARENT` equal to it (single and parallel).
- Without one, the child's env has neither `TRACEPARENT` nor `TRACESTATE`, even when the parent env has them.
- The entry is dropped after the call's `tool_execution_end`.

## Done when

`vp run check` and `vp test` pass.
