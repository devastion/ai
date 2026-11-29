# Find focuses

Five focuses share this file: `simplify`, `speculative-code`, `duplicates`, `dead-code`, `dependencies`. Use the section that matches the prompt. Steps marked (apply) run only in mode `apply`.

## simplify

Find a simpler solution with fewer moving parts (*KISS Principle*, *Deep Modules*).

1. List the moving parts: layers, options, indirections and abstractions. Name each problem by its smell (*Code Smells*).
2. Prefer deletion, explicit logic and existing primitives. Reject abstractions the code does not need.
3. Name the matching refactoring (*Refactoring Catalog according to Fowler*), for example Inline Function, Remove Dead Code, Collapse Hierarchy.
4. (apply) Apply one refactoring at a time. Preserve behavior and security controls.

## speculative-code

Find functionality, configuration, dependencies and abstractions that the current requirements do not need (*YAGNI (You Aren't Gonna Need It)*).

1. List the requirements and quote their source.
2. For each candidate, find the requirement that needs it. With none, it is speculative.
3. Check callers, history and tests before you call code speculative (*Chesterton's Fence*).
4. For a proposed solution that is not yet built, present the smallest change that meets the requirements.
5. (apply) Remove the speculative parts.

## duplicates

Find duplication of the same concept (*DRY (Don't Repeat Yourself)*).

1. Find repeated logic, data and rules.
2. For each pair, decide whether both copies represent the same concept and change for the same reason. Report look-alike pairs under Kept.
3. Prefer the smallest shared unit. Do not couple unrelated behavior.
4. (apply) Merge with Extract Function, Slide Statements or Pull Up Method. Preserve contracts: signatures, return values, errors and side effects.

## dead-code

Find unreachable and unused code.

1. Collect candidates: unused imports, variables, functions, exports, files, options, branches, constants and obsolete comments.
2. Check static references, dynamic loading (string-built names, reflection, plugin discovery), configuration (scripts, manifests, routes, build files) and external entry points (CLI commands, hooks, published API).
3. State why each candidate was added (*Chesterton's Fence*). Give each a confidence level.
4. (apply) Delete only candidates with no live reference. Let the compiler or linter confirm unused imports. Keep tool directives and public API doc comments.

## dependencies

Default target: this project. Mode `read-only` only: recommend, never edit manifests or lockfiles.

1. List declared dependencies from the manifest and lockfile.
2. Find unused packages: search imports, scripts, configuration and tooling use.
3. Find packages that duplicate another dependency or the standard library.
4. Find heavy packages. Use install size or transitive count as evidence.
5. Recommend removals or replacements with evidence.
