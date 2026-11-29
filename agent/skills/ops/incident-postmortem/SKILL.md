---
name: incident-postmortem
description: Writes a blameless postmortem with timeline, impact, root cause and action items. Use when the user asks for a postmortem, incident review, RCA, outage write-up, or lessons learned after a failure or incident.
---

# Incident postmortem

Produce a blameless postmortem that separates evidence from guesses and ends in owned actions.

## Defaults

- Gather evidence from logs, alerts, commits, deploy history and chat. Cite each source.
- Use the Five Whys for the causal chain. Ask the user only for facts no source holds.

## Workflow

1. **Collect.** List the evidence sources and read them before writing.
2. **Timeline.** One row per event: `YYYY-MM-DD HH:MM` (24-hour, state the timezone), event, source. Include detection, escalation, mitigation and resolution.
3. **Impact.** Users or systems affected, duration, data loss, money, and how each was measured.
4. **Root cause.** Ask why, five times, each answer backed by evidence. Stop at a cause the team can change.
5. **Contributing factors.** Missing alerts, unclear runbooks, risky defaults, slow detection.
6. **What went well.** Short list.
7. **Action items.** Each has an owner, a due date, and a verifiable outcome. Tag as prevent, detect or mitigate.

## Validation

Before finishing, check that:

- Every timeline row has a source.
- Each "why" is marked fact or hypothesis. A hypothesis lists the evidence that would confirm it.
- No sentence names a person as the cause.
- Each action item traces to a cause or factor, and has an owner.

## Gotchas

- Do not write "human error" as a root cause. Ask why the system allowed it.
- Do not stop at the trigger (the bad deploy). Find why it was not caught.
- Do not fill timeline gaps by guessing. Mark them as unknown.
- Distinguish when something happened from when it was noticed.
- Do not assign an owner the user did not name. Mark it "proposed owner".
- Avoid vague actions such as "be more careful" or "improve monitoring". Name the alert, test or guard.
- Do not invent metrics. Write "not measured" when impact has no figure.
