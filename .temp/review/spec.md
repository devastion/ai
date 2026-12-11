# Spec: `review` extension (`/review`, `/end-review`)

Decided in the grilling session (Q2, Q3, Q5, Q7, Q15, Q16). Ideas from mitsuhiko `extensions/review.ts` (Apache-2.0);
no code or prompt text copied.

## What

A first-party extension `packages/review` that starts a **Review session**: it picks a target, branches the session
back to its start so the review sees no earlier conversation, and hands the target to the bundled `review` **Skill**,
which stays the one home of the review instructions. `/end-review` returns to where the user was.

## Behaviour

- **`/review [target] [--extra "<text>"]`**, target one of:
  - `uncommitted`: staged, unstaged and untracked changes against `HEAD`.
  - `branch <name>`: the current branch against the merge base with `<name>` (its upstream if it has one).
  - `commit <sha>`: one commit.
  - `pr <number|GitHub URL>`: a pull request, checked out locally.
  - No target: a kit `select` of the four, the default first: `uncommitted` when the work tree is dirty, else
    `branch <default branch>` when on another branch, else `commit`. Branch and commit then get their own `select`
    (local branches without the current one, default branch first; the last 20 commits); PR gets an `input`.
- **Refuses** (notify, nothing changes) outside a git repo, while the agent is busy, while a review session is active,
  and when the bundled `review` skill is not loaded.
- **PR**: `gh pr view <n> --json title,baseRefName,headRefName`; refuses when tracked files have changes; a kit
  `confirm` "Check out PR #<n> (<head>)?" then `gh pr checkout <n>`. git and gh run with `pi.exec`, outside the gate;
  the confirm is the user's approval.
- **Session**: in a non-empty session, `ctx.navigateTree(<first entry's id>, { summarize: false, label: 'review' })`
  and clear the editor; record a hidden `review-session` entry `{ originId, originBranch }`; show the widget
  `Review session · /end-review to return`. In an empty session the review runs in place with `originId: null`.
- **Prompt**: `pi.sendUserMessage('/skill:review <target sentence>[\n\n<extra>]', { expandPromptTemplates: true })`,
  where the target sentence names the scope and the exact git command that shows it (`git diff <merge-base>`,
  `git show <sha>`, …).
- **`/end-review`**: a kit `select`: *Return* / *Return with a summary* / *Return and fix the findings*.
  - Return: `navigateTree(originId, { summarize: false })`.
  - Summary and fix: `navigateTree(originId, { summarize: true, customInstructions: SUMMARY_PROMPT, replaceInstructions: true })`;
    fix then sends `FIX_PROMPT` as a user message.
  - When the review checked out a PR and `originBranch` differs from the current branch and the tree is clean, a kit
    `confirm` offers `git switch <originBranch>`.
  - No active review session: notify "No review session to end."
- Summary sections: Target, Verdict, Findings (severity *blocking* / *should fix* / *nit*, `path:line`, why, fix), Not
  checked. FIX_PROMPT: fix blocking then should-fix findings, explain any skipped, run the project's checks, report.
  Severities match `skills/review`.

## Options (`extensions.json` key `review`)

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Whether `/review` and `/end-review` are registered (takes effect on `/reload`). |

## Acceptance criteria

1. `/review uncommitted` in a session with history starts a branch with no earlier messages; the model's first request
   contains the review skill's instructions and `git diff HEAD`.
2. `/review` with no argument preselects `uncommitted` on a dirty tree.
3. `/review pr 12` with a dirty tracked file refuses before running `gh pr checkout`.
4. `/end-review` → Return puts the leaf back at the origin; the review branch stays in `/tree`.
5. `/end-review` → Return and fix the findings leaves the summary on the origin branch and sends the fix prompt.
6. `--extra "focus on error handling"` appears in the prompt.

## Out of scope

Automatic fix loops (a **Goal** covers that), folder snapshot reviews, `REVIEW_GUIDELINES.md` files, saved custom
review instructions.
