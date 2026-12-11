---
name: pr
description: Draft a pull request title and body from a branch's changes. Use when the user asks for a PR description or to open a pull request.
---

# pr

1. Find the base branch (the user's choice, the upstream default branch, or `main`) and read
   `git log --oneline <base>..HEAD` and `git diff <base>...HEAD`. With uncommitted changes, ask whether they belong in
   the PR.
2. Read the repository's PR template (`.github/pull_request_template.md` or similar) and recent merged PRs for style.
   Follow the repository's template when there is one; otherwise use [the PR template](templates/pr.md).
3. Write a title in the repository's style: imperative, specific, under 72 characters.
4. Write the body for a reviewer who has not seen the work: group the changes that matter by area instead of listing
   commits, and give verification steps a reviewer can run.
5. Return the title and body. Pushing the branch and creating the PR publish work: do them only when the user asks,
   with the forge's CLI (`gh pr create`) when it is installed.
