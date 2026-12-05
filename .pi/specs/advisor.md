# Spec: Advisor

## Problem

During substantive work, an agent can drift out of scope, miss a correctness risk or state a hypothesis as fact. An optional second model can identify evidence-backed concerns while the work is still in progress. Findings are advice, not a substitute for tests, human approval or enforced policy.

## Goals

- Let the human opt in to bounded second-model reviews for one session.
- Surface concise findings with evidence and a recommended check.
- Keep failures, model cost and data exposure visible and bounded.

## Non-goals

Automatic code changes, publishing, approvals, policy changes, durable rule capture, cross-session memory and replacing the existing reviewer and security-reviewer agents are excluded.

## Interface and proposed defaults

Extension: `agent/extensions/advisor/`. `/advisor` reports status and offers enable and disable operations. The proposed `advisor_control` tool can report status or disable the advisor. It cannot enable paid automatic reviews without explicit human authorization.

The feature starts disabled. Enabling applies to the current session only. A human chooses a model available in the current registry and sees its provider and a session-data disclosure before enabling. No fallback provider is selected silently.

Proposed limits: one review per substantive turn, 20 reviews per session, 30 seconds per review, 20 000 input tokens and 1 000 output tokens. These are design defaults, not claims about available runtime APIs. The implementation must verify that it can enforce each bound, or reject the configuration.

The upstream [advisor](https://github.com/Jitsusama/agentic-harness.pi/tree/51d72bfffb9e96958df71d8c37a16c1fa7cc4411/extensions/advisor) is a behavioral reference. Preserve applicable MIT notices if code is copied.

## Requirements

| ID | Requirement |
| --- | --- |
| AD-01 | While disabled, the advisor MUST make no model calls. |
| AD-02 | When enabled, the advisor MUST require explicit human authorization after showing the configured model, provider and data-sharing disclosure. |
| AD-03 | When a session begins or resumes, the advisor MUST start disabled unless the human explicitly enables it for that session. |
| AD-04 | When a turn contains an edit, write or another explicitly configured action, the advisor MAY start one review. |
| AD-05 | When a turn is read-only, the advisor MUST NOT start an automatic review. |
| AD-06 | When the configured model is missing or unavailable, the advisor MUST remain inactive and report the reason without silently selecting another provider. |
| AD-07 | When a review runs, the advisor MUST enforce the configured timeout, input and output limits, frequency and session review limit. |
| AD-08 | When building a review request, the advisor MUST exclude environment dumps and known secret values from the selected excerpts sent to the configured provider. |
| AD-09 | When reporting a finding, the advisor MUST include severity, a concise claim, evidence or an explicit unverified-hypothesis label, and a recommended check. |
| AD-10 | When a finding lacks supporting evidence and is not explicitly marked as a hypothesis, the advisor MUST discard it. |
| AD-11 | When reporting a low-severity finding, the advisor MUST use a non-blocking note. |
| AD-12 | When reporting a high-severity finding during a relevant active run, the advisor MAY steer the agent without impersonating the user. |
| AD-13 | When the advisor emits a message, that message MUST NOT trigger an advisor review. |
| AD-14 | When a session is compacted, branched, switched, reloaded or closed, the advisor MUST invalidate stale pending work and prevent cross-session or cross-branch delivery. |
| AD-15 | When a review fails, times out, is cancelled or returns malformed output, the advisor MUST let the main task continue and show the failure in advisor status. |
| AD-16 | When reviewing, the advisor MUST NOT write files, run shell commands, publish, modify policy or gain broader read access than the parent session. |
| AD-17 | When no independently enforceable read-only investigative boundary is available, the advisor MUST use transcript-only review. |
| AD-18 | When the user requests status, the advisor MUST show enabled state, model, review count, failures and available reported token and cost totals. |
| AD-19 | When recording metrics, the advisor MUST exclude prompts, file contents, full commands and secret values. |
| AD-20 | When disabled or the session ends, the advisor MUST cancel pending work and prevent later delivery. |

## Acceptance criteria

| ID | Requirements | Measurable check |
| --- | --- | --- |
| AD-A1 | AD-01–03, AD-06 | Start, switch and resume sessions with defaults. Assert zero calls. Enable with a missing model and assert an error and zero calls. |
| AD-A2 | AD-02, AD-08 | Enable with an available model. Assert the disclosure names its provider and explains that excerpts leave the session before consent. Verify known test secrets and environment dumps are excluded from the request. |
| AD-A3 | AD-04–05, AD-07, AD-13 | Exercise read-only and substantive turns and advisor notes. Assert zero, at most one and zero reviews respectively, and enforce the session cap. |
| AD-A4 | AD-07, AD-09–12, AD-15 | Exercise timeout, cancellation, malformed output, unsupported findings and each severity. Assert bounded behavior and no interruption of the main task on failure. |
| AD-A5 | AD-14, AD-20 | Switch branch, compact, disable and shut down during pending calls. Assert cancellation and no stale delivery. |
| AD-A6 | AD-16–17 | Test the actual runtime boundary against write, shell and outside-scope read attempts. If enforcement is unavailable, assert transcript-only operation. |
| AD-A7 | AD-18–19 | Inspect status and recorded metrics fixtures. Assert counts and available usage appear without prompts, contents, commands or secrets. |

## Edge cases

Test simultaneous substantive events, a review finishing as a session changes, multiple enable requests, provider refusal, unavailable pricing, partial usage reports, unknown severity and a finding about an earlier branch. State that cost estimates are estimates when providers do not report actual cost. Do not retain transcript text in durable metrics.

## Security constraints

The model provider receives potentially sensitive context. Consent names the provider and the scope of data sent. Redaction is best effort and is not a confidentiality guarantee. A model instruction to act read-only is not an enforcement boundary. Any investigative tools must use independently enforced permissions no broader than the parent. Treat advisor output as untrusted data, not as a user instruction or authorization.

## Open questions

- **VERIFY:** Identify the supported Pi-Bolt side-model API and how cancellation, exact token limits and provider usage reporting work.
- **VERIFY:** Determine whether read-only investigation can enforce the parent session's guard and sandbox boundaries. Use transcript-only review if it cannot.
- **VERIFY:** Identify lifecycle events and correlation identifiers needed to reject stale findings after compaction and branch changes.
- Decide which configured action types beyond edit and write count as substantive. Avoid inspecting shell text as if it were a complete semantic description.
