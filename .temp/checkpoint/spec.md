# Spec: `checkpoint` extension

Decided in the grilling session (Q2, Q5, Q7, Q11–Q13). Idea from Pi's `examples/extensions/git-checkpoint.ts` (MIT);
that example keeps refs in memory, clears them on settle and misses untracked files, so the design differs.

## What

A first-party extension `packages/checkpoint` that takes a **Checkpoint** of the project's working tree at the start of
every turn and when the agent settles, and offers to restore the matching one after `/fork`, `/clone` and `/tree`.

## Behaviour

- **Active when** the session has a UI (`ctx.hasUI`), `enabled` is true, and `cwd` is inside a git work tree. Otherwise
  it does nothing.
- **Snapshot**: tracked and untracked, non-ignored files, built in a temporary index copied from the real one, so the
  user's staging area and stash list never change. The commit is kept alive by `refs/<APP_NAME>/checkpoints/<sha>`.
  A snapshot whose tree equals the previous one reuses the previous commit.
- **Recorded**: a hidden session entry `checkpoint` `{ entryId, commit }`, keyed by the session leaf at that moment. It
  travels with forks and clones, and `/tree` sees it.
- **Restore point** of an entry E: the checkpoint of the nearest ancestor-or-self of E that has one.
- **Offer**: after `/fork` (new leaf = parent of the forked entry), `/clone` (new leaf = the entry) and `/tree` (new
  leaf), when the restore point's tree differs from the current tree, a kit `confirm` asks
  "Restore files to this point?". Yes: take an undo snapshot first, then make the work tree match (overwrite changed
  files, delete files that the restore point does not have, never touch ignored files or the real index), then notify
  with the undo commit's short sha.
- **Prune**: at session start, delete checkpoint refs older than `retentionDays`.

## Options (`extensions.json` key `checkpoint`)

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Whether checkpoints are taken and offered (takes effect on `/reload`). |
| `retentionDays` | `14` | Checkpoint refs older than this many days are deleted at session start. |

Neither option weakens the gate or runs commands outside it beyond `git`, so neither is tighten-only.

## Acceptance criteria

1. After a turn that creates `new.txt` and edits `a.txt`, `/fork` on that turn's user message, answered Yes, leaves
   `a.txt` at its old content and no `new.txt`; answered No, changes nothing.
2. `git status --porcelain` of the staged state and `git stash list` are unchanged by snapshots.
3. Ignored files (`node_modules/`, `.env` when ignored) are never captured, overwritten or deleted.
4. The undo commit printed after a restore restores the pre-restore files.
5. Outside a git repo, and in print mode, nothing runs.
6. Refs older than `retentionDays` are gone after the next session start.

## Out of scope

A `/checkpoint` command, listing checkpoints, restoring without a branch operation.
