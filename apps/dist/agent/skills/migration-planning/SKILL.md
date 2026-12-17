---
name: migration-planning
description: Sequence a staged data, schema, protocol or configuration migration with mixed versions, backfill, cutover and rollback. Use for rollout plans, not just identifying affected consumers.
---

# Make every intermediate state safe

1. Inventory readers, writers, retained records, delayed consumers, backups
   and independently deployed clients. State the oldest supported version and
   the invariant that must hold while versions coexist.
2. Build the [compatibility grid](assets/compatibility.md). Add support before
   changing producers. Define the authoritative representation and how to
   resolve divergent writes rather than assuming dual writes are atomic.
3. Plan bounded, resumable backfill with checkpoints, reconciliation and a
   policy for concurrent changes. Use [cutover gates](references/cutover.md).
4. Specify metrics, owner, stop condition and rollback per phase. Separate code
   rollback from data recovery. Mark the first irreversible operation explicitly.
5. Retire compatibility only after evidence covers the retention and rollback
   windows. Return the plan, not an executed migration or a destructive command.
