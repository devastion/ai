---
name: upgrade
description: Move a dependency, runtime or framework to a new version by reading its changelog and migration guide, finding the breaking changes this code uses, and applying them with the checks green. Use when the user asks to upgrade, bump or migrate a dependency, especially across a major version.
---

# upgrade

This skill carries the upgrade out. For an assessment that changes nothing, the user has the `/upgrade-brief` prompt
template.

1. Pin the move: the package, the version installed now (from the lockfile, not the manifest range) and the target
   (the latest release when none is given). Check the target's runtime and peer requirements against the project.
   Done when both versions and any blocking requirement are known.
2. Read every changelog entry and migration guide between the two versions, from the package's repository or
   documentation (use the web tools when available; otherwise the changelog in the installed package after the
   upgrade). List each breaking change, deprecation and behaviour change with its source link.
3. Find which of them this code uses: search for each changed API, option, import path and config key, and note the
   call sites. Done when every listed change is marked used (with `file:line`) or unused.
4. Run the project's checks and tests before changing anything, and note what already fails.
5. Bump the version with the project's package manager so the lockfile updates. Apply the migration for each used
   change, preferring the project's or the package's codemod when one exists. Upgrade one major version at a time when
   the guide says intermediate steps matter.
6. Run the checks, tests and build. A new failure is part of the upgrade: fix it or report it with its cause; do not
   pin around it or silence it.
7. Report the old and new versions, each used breaking change and what changed for it, deprecations left in place,
   and what the checks did not cover (runtime-only behaviour, untested paths).
