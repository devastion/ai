# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.temp/` (gitignored).

## Conventions

- One feature per directory: `.temp/<feature-slug>/`
- The spec is `.temp/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.temp/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Triage state is a `Status:` line near the top of each issue file, one of `needs-triage`, `needs-info`, `ready-for-agent` (fully specified, ready for an AFK agent), `ready-for-human`, `wontfix`
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `.temp/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.
