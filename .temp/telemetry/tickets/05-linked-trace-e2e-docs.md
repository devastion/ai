# 05 Linked Subagent trace: end-to-end check and docs

Status: done (merged 72ef45e)
Blocked by: 01, 02, 03
Spec: `.temp/telemetry/spec.md`, section 1; acceptance criteria 5 and 6.

## Scope

- `tools/harness/test/telemetry.e2e.ts` (or a new suite beside it): run the built agent against the mock model with a
  script that calls the `subagent` tool; read both sessions' JSONL files.
- Docs: `apps/docs/extensions/telemetry.md` (replace the unlinked-Subagent sentence; document inbound `TRACEPARENT`),
  `apps/docs/extensions/subagents.md` (Environment: `TRACEPARENT` set or stripped), `apps/docs/development/internals.md`
  (the `telemetry:tool-span` contract).

## Tests (approved before work starts)

- E2E: the parent's and the child's spans share one trace id, and the child's `session` span's `parentSpanId` is the
  parent's `execute_tool subagent` span id.

## Done when

`vp run check` and `vp test` pass; `vp run build` then `vp run @devastion/harness#test:e2e` passes.
