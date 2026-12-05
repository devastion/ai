# Cycle record (template)
Use an approved location, or maintain in the conversation. Do not store secrets or raw sensitive prompts. Keep version control history; this is working state, not authoritative policy.

```yaml
cycle_id: TLD-001
repository: null
revision: null
stage: discover
status: proposed # proposed / approved / applied / verified / blocked / rejected / closed
access: []
evidence: []
unknowns: []
proposals: []
approvals: []
applied_changes: []
verification: []
human_feedback: []
agent_feedback: []
candidate_evaluations: []
next_actions: []
```
Record exact approved paths/actions, evidence references, actual test results, and decisions with owner. On resume compare revision and recheck affected observations. Only mark an action verified when actual evidence exists. Suggested handoff: current stage, completed work, unresolved questions, candidate diffs, test commands/results, and next recommended action.
