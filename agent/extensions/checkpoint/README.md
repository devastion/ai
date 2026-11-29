# checkpoint

Snapshots your project files before the agent changes them, so `/undo` can put them back. It
works in any directory, with or without a git repository.

## How it works

The extension keeps a private **shadow git repository** per project. Your own repository is never
used: no commits, branches, stashes, hooks or index changes, and `.git/index` keeps its mtime. Every
git call runs with `--git-dir` pointing at the shadow repo and `--work-tree` at the session's
working directory, with hooks, signing, gc, fsmonitor and autocrlf switched off.

Before the first file-changing tool call of a turn (`write`, `edit`, and `bash` unless the command is
clearly read-only), it writes the project files into a per-session index, makes a commit and moves
`refs/pi/<sessionId>`. Parallel tool calls share one snapshot. A turn that changed nothing since the
last snapshot reuses its commit. A `checkpoint:created` entry in the session log records the tree, so
branching in the session tree finds the matching snapshot. If the tool cannot be snapshotted the tool
still runs and you get one warning per session.

## What is stored

Files git would list as tracked or untracked-not-ignored, minus:

- your `.gitignore` files and global excludes;
- `.git/`, `node_modules/`, `.venv/`, `__pycache__/`, `.DS_Store`, `dist/`, `build/`, `.next/`;
- secrets: `.env`, `.env.*` (not `.example`, `.sample`, `.template`), `*.pem`, `*.key`, `id_rsa*`,
  `id_ed25519*`, `*.p12`, `*.pfx`, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`;
- files larger than `maxFileSizeMB` (a stale earlier version is dropped too; `/checkpoint diff` lists them);
- anything in `extraExcludes`;
- everything, when the project has more than `maxFiles` files (one warning, no snapshot).

Nested git repositories are not followed.

## What a restore changes

`/undo` and `/checkpoint restore <n>` make the stored files match the snapshot: modified files are
rewritten, deleted files come back, files that did not exist then are removed. They never touch
ignored, excluded, over-size or secret files, never run `git clean`, and never touch your repository.
Before a confirmed restore the current files are saved as a `pre-restore` snapshot, so `/undo` again
toggles back. A restore needs a UI and an idle agent. Restoring does not undo anything outside the
project directory, such as installed packages, databases or remote effects of a command.

## Commands

| Command | Does |
| --- | --- |
| `/undo` | Restore the newest snapshot whose files differ from the current ones |
| `/checkpoint`, `/checkpoint list` | Pick a snapshot newest first (TUI) or post the list. Line: `[n] HH:mm turn t · prompt · files` |
| `/checkpoint diff <n>` | `git diff --stat` from snapshot n to the current files (40 lines) |
| `/checkpoint restore <n>` | Restore snapshot n after confirmation |
| `/checkpoint save` | Take a snapshot now (reason `manual`) |

The footer shows `⎌ N` for the session's automatic and manual snapshots. After `session_tree`
navigation, if the files differ from the nearest earlier snapshot you get a notice; files are never
restored on their own.

## Where it is stored

`<agent dir>/checkpoints/<first 16 hex of sha256(realpath(cwd))>/`: a bare repo with one index file
`index-<sessionId>` and one ref `refs/pi/<sessionId>` per session. A fork continues from its parent
session's chain. On session start a background job removes refs of sessions idle longer than
`maxAgeDays` (never the current one), and runs `git gc` with git's default prune age at most once a
day (`pi-last-gc`). Each session keeps its newest `keepPerSession` snapshots; older commits are cut
from the chain by rewriting it with the same trees.

## Config

`<agent dir>/checkpoint.json`. An invalid key falls back to its default with a warning.

| Key | Default |
| --- | --- |
| `enabled` | `true` |
| `maxFileSizeMB` | `5` |
| `maxFiles` | `20000` |
| `gitTimeoutMs` | `10000` |
| `keepPerSession` | `100` |
| `maxAgeDays` | `14` |
| `extraExcludes` | `[]` (gitignore syntax) |
| `fileChangingTools` | `["write", "edit", "bash"]` |

## Limits

- **Subdirectory cwd and `.gitignore`**: git reads `.gitignore` files below the work tree only. When pi
  starts in a subdirectory of a repository, the repository's parent `.gitignore` files are not applied,
  so files they ignore may be snapshotted (the built-in excludes and size limit still apply).
- **Read-only bash detection** is a short allowlist on top of a heuristic command splitter. A command it
  cannot parse counts as mutating. It never skips a snapshot it is unsure about.
- **SSH**: while the `ssh` extension is connected, no snapshots are taken (status `⎌ off (ssh)`) and
  restore is refused. Checkpoints cover local files only.
- Files changed between the snapshot and the tool's effect by another process are part of the next one.
- Git must be installed; without it the extension turns itself off for the session with one warning.
