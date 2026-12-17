---
name: change-impact
description: Map who depends on a proposed or changed API, behavior, configuration or data format. Use for compatibility, migration and rollout questions, not a general code tour.
---

# Map the consequences of one change

1. Define the before and after contract, including what must not change. Name
   the baseline: released version, revision, working tree or proposed design.
2. Start at the owner. Follow references to direct consumers, then cross module
   boundaries only where the changed value, error or side effect propagates.
   Use symbol navigation when available. Check aliases, registration tables,
   serialized names, generated clients and external documentation for uses
   that a call graph misses.
3. Trace one representative input through each distinct consumer behavior.
   Check missing values, defaults, old inputs, errors and persisted state where
   relevant. No local callers does not establish that a public API is unused.
4. For independently released components or stored data, consult
   [rollout compatibility](references/rollout.md). For a package change, use
   `dependency-analysis` if available to establish which version actually runs.
5. Link affected behavior to its tests, examples, specifications and operational
   instructions. Identify the smallest check that would expose each break.

For silent changes, distinguish whether each caller omits, overrides or persists
an option. A successful parse can still ignore the key. Trace a non-default
value to the observable reader. For retries, check whether a repeated operation
is safe after a lost response. Use `migration-planning` for an actual cutover.

When the safety of a diff is in doubt, find the one fact it is safe because
of, such as "this call only drops entries that are already dead". State how
far that fact is established: asserted, cited at `file:line` or in library
source, walked through step by step, shown by a script that calls the real
code, or reproduced in the running application. Report the level reached. A
convincing explanation is not proof; call the fact proven only once a script
or reproduction has shown it.

Return the highest-risk effects first: consumer and evidence → observable
change → required action or compatibility measure → verification. Separate
confirmed breakage, possible exposure and known unaffected paths. State search
limits rather than claiming exhaustive coverage. This analysis does not grant
permission to modify consumers or run migrations.
