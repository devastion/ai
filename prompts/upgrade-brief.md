---
description: Assess what upgrading a dependency to a target version would change here
argument-hint: '<package> <target-version>'
---

Prepare an upgrade brief for the package $1 at version $2. Full request: $ARGUMENTS

If the package or the target version is missing, ask for it. Find the installed and locked version and the runtime and
peer constraints. When the `subagent` tool is available, send a `researcher` subagent for the official release notes,
migration guides and API changes between the two versions, and a `scout` subagent to list the local imports, calls,
configuration and tests that use the package; otherwise do both yourself. Confirm the important findings yourself.
Leave dependencies, the lockfile and the workspace unchanged.

Map each relevant upstream change to the local code it affects, with `path:line`. List the edits required, the
compatibility and dependency blockers, and the smallest check that exercises each affected path. Cite the upstream
sources and say what remains unknown.
