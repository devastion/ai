---
name: persisted-state-migration
description: Plan or check a change to the format of saved data such as sessions, checkpoints, caches, settings or database records, covering existing data, interrupted upgrades, reopening and rollback. Use when a change alters what is written to disk or a database and old data must keep working.
---

# persisted-state-migration

Work on copies of existing data and keep the original recoverable. Before touching real data, follow the user's
approval rules and have a backup whose restore you have checked.

1. Map the formats: the old and new readers and writers, the version marker, and what the project promises about
   recovery and rollback. Done when each is cited as `path:line`.
2. Choose representative old data, including records with optional values missing, and decide which fields and
   user-visible behaviour must survive. Label any sample you made up rather than took from real data.
3. Upgrade: open a copy with the new version, check the data and behaviour, then reopen it and check that the
   migration does not run again or drift. Where the upgrade can be interrupted, stop it around the durable write or
   the version marker and check that reopening recovers from each state.
4. Rollback, where it is promised: read the upgraded copies with the old version. Find the point after which
   downgrade stops working and whether it loses data written after the upgrade.
5. Resolve choices that lose data or block rollback with the user before implementation.
6. Report a matrix of data and versions with the commands and outcomes, the recovery procedure, and the cases you did
   not check. Follow the project's policy before adding tests.
