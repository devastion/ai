# Understand focuses

Six focuses share this file: `explore`, `explain`, `trace`, `why`, `dive-deeper`, `invariants`. Use the section that matches the prompt.

## explore

Default target: this repository.

Explore the target.

1. Inspect the structure, entry points, dependencies, architecture, data flow and tests.
2. Describe the structure at context, container and component level (*C4-Diagrams*).
3. Identify the conventions and constraints.
4. Reference files and symbols.
5. Label each claim as fact or assumption.

## explain

Explain the target in plain technical language.

1. Cover its purpose, behavior and important edge cases.
2. Reference the relevant files and symbols.
3. Define each internal term at first use (*Curse of Knowledge*).

## trace

Trace the execution path of the target.

1. Follow the calls, data transformations, state changes and side effects from entry point to completion.
2. Reference source locations.

## why

Explain why the target is implemented this way.

1. Inspect the surrounding code, tests and Git history. If you cannot read Git history, say so under Unknown.
2. Find the reason the code exists before you judge it (*Chesterton's Fence*).
3. Separate documented rationale (comments, docs, commit messages, tests) from inference. Cite the source of each documented item. Mark each inference as inferred.
4. State whether the original constraints still apply, and the evidence for the answer.

## dive-deeper

Default target: the current task.

Investigate the target beyond the immediate implementation. This focus widens the scope to related components and indirect effects.

1. Inspect the related components, dependencies, callers, tests, configuration and indirect effects.
2. Support each conclusion with evidence.

## invariants

Identify the conditions that must remain true before and after changes to the target.

1. Inspect the contracts, state transitions, dependencies and existing tests.
2. Write each condition as precondition, postcondition or invariant (*Design by Contract*).
3. Name where each condition is enforced or tested. Mark a condition with no enforcement as unenforced.
