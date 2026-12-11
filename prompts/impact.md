---
description: Map who depends on a proposed change and what could break, before editing
argument-hint: '<proposed change>'
---

Assess the impact of this proposed change before anything is implemented: $ARGUMENTS

If the proposal is unclear in a way that changes the answer, ask what behaviour or boundary is changing. For a broad
search, when the `subagent` tool is available, send a `scout` subagent to map the affected readers, writers, fixtures
and docs, and read the key references yourself. When the change touches a public contract (a CLI flag or output, a
config key or default, an exported API, a stored or serialized field), load and follow the `contract-compatibility`
skill. Change no files.

Lead with who is affected and what would break. Then give the current and the proposed behaviour, each affected
consumer with its `path:line` and one check with its expected outcome, keeping observed behaviour, predicted breakage
and consumers you cannot verify apart. End with the smallest safe change or migration, and the decisions needed before
implementation.
