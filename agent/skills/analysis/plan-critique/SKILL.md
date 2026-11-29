---
name: plan-critique
description: Critiques your own plan, approach or conclusions and reports what does not hold. Use when the user asks to challenge or rethink an approach, list assumptions or unknowns, or back claims with evidence. To question the user instead, use grilling.
---

# Plan critique

Critique your own plan, approach or conclusions. Question your own work, not the user. The `grilling` skill questions the user.

## Defaults

- Mode `read-only`: never modify files. Never commit or push.
- The prompt can name one focus from Pointers. With no focus, use focus `challenge`.

## Workflow

1. **Gather.** Read the files, docs and command output that bear on the target. Run read-only checks when you have a tool for them.
2. **Test.** Apply the focus procedure to your own claims.
3. **Classify.** Mark each claim verified, unverified or contradicted. Name the check that would settle each unverified claim.
4. **Report.** Use the report shape below.

### Focus procedures

- **`challenge`** (Devil's Advocate, Premortem, Occam's Razor): state the approach in two sentences. Argue against it with the strongest case. Assume it failed and rank the causes. Name each part the evidence does not require. If justified, propose a better approach and compare.
- **`rethink`** (First Principles Thinking): state the problem without reference to the current approach. List verified facts and constraints. Derive what any solution must satisfy. Compare the result with the current approach and name what was misunderstood.
- **`assumptions`**: list the assumptions the task made. Classify each and give the source for verified and contradicted ones. State the consequence if each is wrong. Put the ones that affect correctness first.
- **`unknowns`**: list what you do not know. For each, state why it matters and the cheapest way to find out. Put the ones that affect correctness, security or design decisions first.
- **`evidence`**: list each conclusion. Support it with a source, a doc or an executed check. Retract each unsupported claim.

### Report shape

1. **Bottom line**: one to three sentences. State whether the approach holds, and what changes if it does not.
2. **Findings**: ordered by effect on correctness, each with a `path:line` or source and the consequence.
3. **Next checks**: the cheapest check that settles each open point.

Omit an empty section.

## Validation

Every finding carries a `path:line` or source. Drop or downgrade a finding that rests only on a guess.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `challenge` | read-only | current approach | Focus procedures |
| `rethink` | read-only | the problem | Focus procedures |
| `assumptions` | read-only | current task | Focus procedures |
| `unknowns` | read-only | current task | Focus procedures |
| `evidence` | read-only | current conclusions | Focus procedures |
