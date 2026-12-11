---
description: Reduce a failure to the smallest repeatable setup and commands
argument-hint: '<failure>'
---

Reduce this failure to the smallest repeatable example: $ARGUMENTS

First record the exact symptom, the expected behaviour, the runtime and versions, the inputs and the command, and what
tells this failure apart from other errors. Work in a disposable copy (a temporary directory or a detached worktree)
with made-up data where you can; never copy secrets, and leave the original workspace unchanged. Remove one file, input,
setting or step at a time and rerun, keeping a reduction only while the same failure still shows. Do not fix the
failure or add tests to the repository.

Return the smallest fixture and the commands in order, the expected and the observed output, the setup and environment
it still depends on, any nondeterminism, and what you could not verify.
