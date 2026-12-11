---
name: db-migration
description: Write a schema or backfill migration for a live server database that runs while the application serves traffic, with expand and contract steps, lock-safe DDL, batched backfills and a rollback. Use when the user asks to add, change or remove a table, column, index or constraint on a production database without downtime, or to backfill or transform rows in a large table.
---

# db-migration

1. Read the project's migration tool, its existing migrations and naming, and the code that reads and writes the
   affected tables. Done when you know how migrations are created, run and rolled back here.
   When the question is whether old saved data (files, local databases, caches) still opens after an upgrade or
   downgrade, use [persisted-state-migration](../persisted-state-migration/SKILL.md) instead.
2. Find what the change meets in existing data: row counts, nulls, duplicates, values the new constraint or type
   rejects, and which running code still uses the old shape. Ask for the numbers or a query to run when you cannot
   reach the data.
3. Split a breaking change into steps that each work with the code before and after it (expand, migrate, contract):
   add the new column or table as nullable or with a default, write both shapes, backfill, switch reads, then drop
   the old shape in a later migration. [Parallel Change](../refactor/references/techniques/migrations.md) has the
   reasoning.
4. Keep each migration safe on a large table: backfill in batches, build indexes without locking writes where the
   database supports it (`CREATE INDEX CONCURRENTLY`), add constraints unvalidated and validate them separately, and
   keep schema changes out of long transactions. Done when every step names its lock and expected duration.
5. Write the rollback for each step, or state that a step cannot be undone (dropped data) and what restores it
   (backup, the kept old column).
6. Run the migrations up, down and up again against a local or test database with representative rows, then the
   tests. Done when all three runs and the tests pass.
7. Report the steps in deploy order, which code release each needs before or after it, the locks and risks, the
   rollback, and what was not tested against production-sized data.
