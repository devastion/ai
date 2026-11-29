# Focus: conflicts

Default target: the current Git merge conflicts. Find them with `git status --short` and `git diff --name-only --diff-filter=U`.

When no conflicts exist, report that and stop.

1. Inspect each conflicted file and its conflict markers.
2. Determine the intent of both sides. Read the commits of each side, for example with `git log --merge -p -- <path>`.
3. Resolve each conflict and preserve the required behavior of both sides.
4. Flag each ambiguous semantic conflict: both sides compile together but change the same behavior in different ways. Leave it unresolved and state both intents.
5. Search the files for remaining conflict markers.
6. Run the relevant verification commands.

Do not guess.
