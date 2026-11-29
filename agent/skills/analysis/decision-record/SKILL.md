---
name: decision-record
description: Compares architectural options and records the decision as an ADR. Use when the user asks to evaluate an architectural decision, find alternative approaches, assess backward-compatibility risk or write an ADR.
---

# Decision record

Compare real options, including no change, and recommend the simplest sufficient one.

## Defaults

- Focus `alternatives` and `compatibility` run in mode `read-only`: never modify files.
- Focus `adr` runs in mode `apply` and writes only the ADR file.
- Never commit or push.
- The prompt can name one focus from Pointers. With no focus, use focus `alternatives`.
- If the target is missing, report that and stop.
- Write the record with the sections of `templates/adr.md` (MADR). The project's existing ADR format wins.

## Workflow

1. **Scope.** Read the target and the code it directly affects (callers, new units). Read the manifests and docs that bound the decision.
2. **Frame.** State the problem, the constraints and the decision drivers. When the task gives none, state your assumptions.
3. **Options.** List the real options. Include the option to make no change. Check each option against the code and the docs.
4. **Compare.** Apply the criteria of the focus procedure. Rate each option against the quality attributes and name the sensitivity and tradeoff points (ATAM). Mark each finding as **confirmed** (you verified it) or **inferred** (name the check that would confirm it).
5. **Recommend.** Pick one option: among those that satisfy the constraints, the one with the fewest assumptions and moving parts. Name the first action and flag choices that are hard to reverse.
6. **Record.** In focus `adr`, fill `templates/adr.md` and save it as described under ADR location. Other focuses report with the shape in their focus procedure.

### Focus procedures

- **`alternatives`**: find the approaches that solve the problem, including the current one and no change. Compare them on correctness, complexity, maintainability, performance and compatibility. Recommend the simplest sufficient one (Occam's Razor). Report a table: option, main benefit, main cost, risk, then the recommendation.
- **`adr`**: compare the options on complexity, coupling, performance, security, reliability, migration cost and reversibility. Rate each with ATAM and name the tradeoff points. Recommend the simplest sufficient option and write the ADR. Do not implement the decision.
- **`compatibility`**: inspect public interfaces, configuration, persisted data and behavioral contracts. Find the consumers: callers, exported names, documented APIs and stored formats. For each risk, state which consumer breaks and how, and the migration it needs.

### ADR location

- Read `GLOSSARY.md` when it exists. Use its terms. Never edit it from this skill.
- Find the project's ADR folder (`docs/adr/` by default, or a context folder named by `GLOSSARY-MAP.md`). Follow the naming, numbering and format of the existing records.
- When no records exist, use `templates/adr.md` and the file name `docs/adr/NNNN-slug.md`. Scan the folder for the highest number and add one. Create the folder only when you write the first record.
- Use the `domain-modeling` skill only to find where ADRs and the glossary live and to use glossary terms. Never take the ADR format from it.
- A decision deserves a record when it is hard to reverse, surprising without context and a real trade-off. When one condition fails, say which one under More Information and still write the record that the caller asked for.

## Validation

Before you finish, check that every claim has evidence, all options use the same criteria, and the recommendation names one option. In focus `adr`, check that the record follows the project's ADR format and that no other file changed.

## Gotchas

- Never edit an accepted record. Write a new record that supersedes it.
- Support each claim with evidence: `path:line`, a command result or a concrete scenario.
- Never invent an option to fill a table. When the answer is clear, say so and list no weak alternatives.
- With no write tool, return the record in the output with its intended path.

## Pointers

| Focus | Mode | Default target | Reference |
| --- | --- | --- | --- |
| `alternatives` | read-only | none | Focus procedures |
| `adr` | apply | none | Focus procedures |
| `compatibility` | read-only | none | Focus procedures |

- `templates/adr.md`: record template.
