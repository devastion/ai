import { checklist, p, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const databaseMigration: Doc = skillDoc({
  name: 'database-migration',
  description:
    'Plans, validates and executes data and schema migrations with expand/contract, dry run, backup and rollback. Use when the user asks to plan or run a database migration, alter a schema, backfill data, rename or drop a column or table, or move data between systems. To review a migration script or query, use sql-review.',
  frontmatter: { 'disable-model-invocation': true },
  title: 'DB migration',
  intro: [
    p(
      'Change schema or data without losing data or breaking running code. Plan first, validate second, execute last.',
    ),
  ],
  defaults: [
    ul([
      'Use expand/contract: add the new shape, dual-write and backfill, switch reads, then remove the old shape in a later release.',
      "Use the project's migration tool. Write a hand-run script only when the tool cannot express the change.",
    ]),
  ],
  workflow: [
    p('Copy this checklist and tick it off:'),
    checklist([
      [
        false,
        '1. Write the plan: current state, target state, ordered phases, owner, and the rollback step for each phase.',
      ],
      [
        false,
        '2. Mark each phase as reversible or destructive (drop, truncate, overwrite, type narrowing).',
      ],
      [false, '3. Take a backup or snapshot. Record its location and restore command.'],
      [
        false,
        '4. Dry run on a copy of production-shaped data. Record row counts, duration and locks.',
      ],
      [false, '5. Show the plan and dry-run result to the user. Wait for approval.'],
      [false, '6. Execute one phase at a time. Verify after each phase.'],
      [false, '7. Run the contract phase only after no running code reads the old shape.'],
    ]),
  ],
  validation: [
    p('Do not execute until all hold:'),
    ul([
      'The restore command ran successfully against the backup on a scratch target.',
      'The dry run reports the expected row counts, and the rollback step ran on the copy.',
      'Row counts and a checksum or sample comparison match between old and new shape after each phase.',
    ]),
  ],
  gotchas: [
    ul([
      'Stop and ask before every destructive phase, even when the plan was approved earlier.',
      'A backup never restored is not a backup.',
      'Deploy code that tolerates both shapes before the expand phase runs, and keep it until contract completes.',
      'Backfill in batches with a resumable cursor. One huge transaction holds locks and cannot resume.',
      "Adding a NOT NULL column, a default, or an index can lock a large table. Check the engine's online options with EXPLAIN or its docs.",
      'Do not edit a migration already applied elsewhere. Write a new one.',
      'Never run against production to "test". Name the target environment in every command.',
      'A rollback that needs the dropped data is not a rollback. Contract steps are one-way, so take a fresh backup before them.',
    ]),
  ],
});
