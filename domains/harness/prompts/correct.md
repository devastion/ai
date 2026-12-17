---
description: Turn a mistake agents keep repeating in this repository into a check that prevents it.
argument-hint: '[correction or mistake class]'
---

# Make a repeated mistake impossible

Focus: $@

Assume each contributor is an agent that sees only the files it opened,
copies the nearest example and takes the shortest path that compiles. Start
from the focus or the correction just given in this session. Otherwise find
mistake classes in recent commits, reverts, review comments, instruction
files and comments that explain workarounds. A class counts once it has
happened twice.

Fix each class at the highest level that works. First architecture: one
owner per piece of state, one supported way per task, internals that cannot
be imported, one source of truth and old paths deleted. Then types, then a
lint or CI check whose message names what to use instead, then a behavioral
test. Use instruction text last and only for judgment calls, because nothing
fails when an agent skips it. If the pattern is already common, fail only on
new occurrences.

Before editing, present each class with its evidence, the level chosen and
why a higher level does not work, and wait for approval. Then fix the most
frequent classes one at a time. Prove each new check fails on a real past
instance and passes after the fix, and run it the way CI does. An exception
goes on the offending line with a reason. Report each rule with what now
enforces it and propose removing instruction text the check made redundant.
Do not commit.
