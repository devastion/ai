# GitHub issue completion

Issue completion is off by default. To opt in for a Pi process, set the user environment variable `PI_GITHUB_ISSUE_COMPLETION=1` before launching it. Remove the variable or set it to another value to disable it. Do not set it from project configuration.

In a trusted local TUI with confirmed inactive SSH status, type `#` followed by a number or title text at a whitespace-delimited token boundary. Suggestions are suppressed when the cursor is inside a token. Select a suggestion to insert `#number`. Only open issues are listed. Existing completion providers take precedence when they already have suggestions.

A numeric token such as `#123` looks up that exact issue, including issues outside the most recent 50; it does not search for numbers starting with those digits. Empty and title searches filter only the first 50 open issues returned by `gh issue list`, so matching older issues may be missing. Title matching is local, not a repository-wide search.

Each request reads the local Git remote configuration and requires exactly one remote URL, pointing to github.com using HTTPS or Git SSH syntax. Multiple remotes, unsupported hosts and malformed URLs are rejected. It invokes Git and then `gh issue list` or `gh issue view` with fixed arguments, disabled prompts, a five-second timeout per process and bounded output. Failures are silent and leave other completions available. `gh` must already be installed and authenticated; the request contacts GitHub and may disclose the selected repository to GitHub. Results are not cached. SSH status, session replacement, cancellation, trust and workspace changes invalidate in-flight results; a process that cannot be cancelled may continue until its timeout.

If no SSH status responder confirms an inactive connection, completion remains disabled. This intentionally fails closed.
