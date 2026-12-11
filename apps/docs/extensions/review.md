# @devastion/review

Runs the bundled `review` skill on a chosen target in a review session that starts from the beginning of the
conversation, so the review sees none of the earlier talk. `/end-review` returns to where the user was. Compiled into the
agents that list `review` in `apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; targets and the prompt sentences: `src/target.ts`; git and gh calls: `src/git.ts`.
- Options: `src/config.ts`, key `review` in `extensions.json`: `enabled` (default `true`).
- Commands: `/review [target] [--extra "<text>"]`, `/end-review`.
- The review instructions live in the bundled `review` skill. This extension adds only the target sentence, the summary
  prompt and the fix prompt.

## When it runs

Only when the agent has the `review` skill, the working directory is inside a git work tree, and the agent is idle. A
review session that is already active also refuses a new `/review`. Each refusal is a notice; nothing changes.

## Targets

| Target          | Reviews                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uncommitted`   | staged, unstaged and untracked changes against `HEAD`                                                                                                                                    |
| `branch <name>` | the current branch against its merge base with `<name>`: the upstream of `<name>`, else `<name>`, else `origin/<name>`; otherwise it fails with `No branch named <name> to compare with` |
| `commit <sha>`  | one commit, shown with `git show`                                                                                                                                                        |
| `pr <n or URL>` | a GitHub pull request, checked out locally; a URL with a suffix (`/files`) works                                                                                                         |

With no target, a menu offers the four targets (`Uncommitted changes`, `Branch`, `Commit`, `Pull request`) with the
likely one first: `Uncommitted changes` when the work tree is dirty, `Branch` when on a branch other than the default,
otherwise `Commit`. The branch and commit choices then list the other
local branches (default branch first) and the last 20 commits. The pull request choice asks for a number or URL.

`--extra "<text>"` adds a line of focus to the review prompt, for example `--extra "focus on error handling"`.

## The review session

In a session with history, `/review` goes back to the first entry of the session, clears the editor and starts the
review there. The branch the user left is kept, and the extension records a hidden `review-session` entry with the
origin's leaf and the branch name. The review stays on its own branch, visible in `/tree`. In an empty session the
review runs where it is, with no origin to return to.

While the session is active, a widget reads "Review session · /end-review to return". The session is found from the
current branch's entries, so after `/tree` moves away from the review, `/end-review` reports that there is no session.

## Ending the review

`/end-review` refuses while the agent is busy (`Wait for the agent to finish before /end-review.`). Otherwise it offers
three choices:

- **Return**: navigates back to the origin. The review branch stays in `/tree`.
- **Return with a summary**: the summary of the review (target, verdict, findings by priority P0–P3, what was not checked)
  is written on the origin branch.
- **Return and fix the findings**: the summary is written as above, then the findings go to the bundled
  `review-triage` skill (`/skill:review-triage`), which verifies each finding before any code changes and lets the user
  pick what to fix. When that skill is not loaded, a fix prompt starts fixing the P0 (blocking) and then the P1 (should
  fix) findings, runs the project's checks and reports.

In a review that started in an empty session there is nothing to navigate to. The review then stays on its own branch:
Return only marks it finished, the summary choice sends the summary prompt as a message, and the fix choice sends the triage
(or fix) prompt.

After any review ends with `/end-review`, when the work tree is clean (untracked files included) and the branch differs
from the one the review started on, a confirm offers `git switch <branch>` to return to it.

## Git and gh

The extension runs `git` and `gh` through Pi's `exec`, outside the safety gate. Those commands only read history and
change the checked-out branch, and the pull request checkout waits for the user's confirm. A pull request review refuses
when tracked files have changes, before `gh pr checkout` runs. When `gh` fails (missing, not logged in, no such pull
request), the notice names `gh` and its error output, and nothing is checked out.

<!--@include: ../.vitepress/options/review.md-->
