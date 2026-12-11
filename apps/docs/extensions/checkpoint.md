# @devastion/checkpoint

Snapshots the project's working tree at the start of every turn and when the agent settles, and offers to restore the
matching snapshot on `/fork`, `/clone` and `/tree`. Compiled into the agents that list `checkpoint` in
`apps/agents/agent.config.ts`.

- Entry: `src/index.ts`; git plumbing: `src/git.ts`; restore-point lookup: `src/points.ts`.
- Options: `src/config.ts`, key `checkpoint` in `extensions.json`: `enabled` (default `true`) and `retentionDays`
  (default `14`).

## When it runs

Only when the session has a UI (not print mode), `enabled` is true, and the session's working directory is inside a git
work tree. Otherwise nothing runs.

## Snapshots

At the start of each turn and when the agent settles, the extension records the work tree's state: tracked and
untracked files that git does not ignore. The snapshot is built in a temporary index, so the staging area and the stash
list do not change. Each snapshot is a commit kept alive by a ref under `refs/<app>/checkpoints/`. When the tree is the
same as the previous snapshot, the previous commit is reused.

The session records each snapshot as a hidden `checkpoint` entry, keyed by the session leaf at that moment. Entries
travel with forks and clones and are visible to `/tree`.

## Offering a restore

When `/fork` or `/clone` is about to create the new session, and after `/tree` moves the leaf, the extension finds the
restore point of the new leaf: the checkpoint of the nearest
entry on its path (the leaf itself included) that has one. When the work tree differs from that checkpoint, a dialog asks
"Restore files to this point?". No restore point, or identical files, means no question.

On Yes, the extension first takes an undo snapshot, then makes the work tree match the restore point: it overwrites
files that differ and deletes files the restore point does not have. It never touches ignored files, the staging area or
the stash list. The notice gives the undo commit's short sha, so the pre-restore files can be brought back with
`git checkout <sha> -- :/`.

A restore overwrites every file that differs from the restore point, including edits made outside the agent during the
session. The undo snapshot keeps those edits recoverable.

## Pruning

At session start, checkpoint refs older than `retentionDays` are deleted. A checkpoint entry whose ref was pruned no
longer restores anything.
<!--@include: ../.vitepress/options/checkpoint.md-->
