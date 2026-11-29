# worktree

Runs separate tasks in separate git worktrees, each on its own branch, so parallel work never touches the same files.

## Commands

- `/worktree new <name> [base]` creates `<parent of repo>/<repo>.worktrees/<name>` on branch `wt/<name>` from `base` (default: the current branch), runs the configured setup, and records a `worktree:created` session entry. The base is also stored in the repo's git config (`branch.wt/<name>.worktreeBase`) so `done` and `list` work from any session.
- `/worktree list` shows each worktree with branch, base, clean or dirty, commits ahead and behind its base, and age. The one this session runs in is marked `*`.
- `/worktree switch <name>` shows how to continue in an existing worktree.
- `/worktree done` runs inside a worktree session. It shows the diff stat and commits, stops when there are uncommitted changes, then offers to merge locally (`git merge --no-ff`, branch deleted with `git branch -d`), to keep the branch, or to cancel. A conflicting merge is aborted and nothing else changes.
- `/worktree remove <name>` removes a worktree and always keeps its branch. A dirty worktree needs the typed phrase `discard <name>`.

`base` must be an existing local branch. `new` takes 1-2 arguments, `switch` and `remove` exactly 1.

If a step after `git worktree add` fails (recording the base, copying files), there is no rollback: the `worktree:created` entry is already recorded and the error names the step and what was skipped (setup). Remove the worktree with `/worktree remove <name>` if you do not want it. A merge failure that leaves no merge in progress shows git's own message; a real conflict is aborted, and a failing `git merge --abort` is reported.

Names are kebab-case, 1-40 characters, unique. Commands are refused during an ssh session.

## Starting a session in the worktree

pi 1.7.0's `ctx.newSession` and `switchSession` take no working directory, so an extension cannot start a session in a worktree. The command `cd <dir> && pi` is copied to the clipboard with pi's `copyToClipboard`, and the notification reads `Worktree ready. Run (copied): cd <dir> && pi`. When copying fails, the notification shows `Worktree ready. Run: cd <dir> && pi` instead. `new`, `switch` and `done` all do this.

## Configuration

Global only: `worktree.json` in the agent directory.

```json
{ "root": "", "branchPrefix": "wt/", "setup": [], "copy": [] }
```

- `root`: empty means `<parent of repo root>/<repo name>.worktrees`. A set value must be absolute or start with `~`; it is resolved through `realpath`.
- `setup`: commands to run in a new worktree, each an array such as `["npm", "ci"]`. Each asks for confirmation and has a 10 minute timeout. A failing command stops the rest.
- `copy`: relative files to copy from the main checkout. Secret files (`.env*` except examples, key files, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `.ssh/`; matched ignoring case and again on the resolved path), symlinks on the source or target side and paths outside the repo are refused. Static problems refuse `new` before anything is created; a symlink found while copying is refused before any file is copied, but after the worktree exists.

## Interactions

`guard` prompts for writes from the main session into a worktree (`write.outside-roots`); work in the worktree's own session. `checkpoint` keeps a separate shadow repo per path.
