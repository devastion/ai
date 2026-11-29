# Summarize focuses

Two focuses share this file: `summary`, `scope`. Use the section that matches the prompt.

## summary

Target: a base ref, or the working tree when none is named.

1. Summarize the functional changes and why they matter. Ignore formatting-only changes.
2. Name the affected components, the breaking changes and the migration steps.
3. Flag suspicious or unrelated changes.

The findings section of the report holds only the flagged changes. Put the summary in the bottom line and under Checked.

## scope

Find the original task in the prompt, the issue or the commit messages.

1. Run the Spec axis from `SKILL.md` against that task.
2. List unrelated changes, scope expansion and unrequested improvements.
3. Never recommend discarding uncommitted changes that the user made. Name them instead.
