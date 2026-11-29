# Report focuses

Four focuses share this file: `status`, `next`, `verify`, `check`. Use the section that matches the prompt.

## status

Summarize the task state: completed work, remaining work, modified files, verification results, blockers and open decisions. Be concise.

## next

1. Weigh the outstanding requirements, the risks and the dependencies.
2. Recommend one concrete action and explain why it has the most value now.
3. Do not execute the action.

## verify

Take the requirements from the prompt, the conversation, the plan or the ticket.

1. List each requirement.
2. Inspect the implementation, the diff, the tests, security, compatibility and documentation.
3. Run the relevant checks.
4. Report one line per requirement: `<requirement>: PASS|FAIL|UNVERIFIED, <evidence>`.

Use `PASS` only with a check that you ran in this session (*Definition of Done*). Use `UNVERIFIED` when no check exists or you could not run it.

## check

1. Find the check commands in `AGENTS.md`, then the task runner: `Makefile`, `justfile`, `package.json` scripts.
2. Run the checks that apply to the target, narrowest first. Use check-only flags, never format in place.
3. Report each failure with the command, the exit code, the decisive line and its `path:line`.
