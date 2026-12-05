import { code, ol, p, section, ul } from '@devastion/pi-lib';
import type { Doc } from '@devastion/pi-lib';

import { skillDoc } from '../../../config.ts';

export const sqlReview: Doc = skillDoc({
  name: 'sql-review',
  description:
    'Reviews existing SQL queries, ORM data access and migration scripts for performance and safety, backed by EXPLAIN output. Use when the user asks to review SQL, a slow query, an index, database N+1 queries, a transaction, locking, or SQL injection. For upstream HTTP request fan-out use api-performance; to plan or run a migration, explicitly invoke /skill:database-migration; for application-wide measured optimization, use performance-profile.',
  title: 'SQL Review',
  intro: [
    p(
      'Find performance and safety defects in queries and migrations, with evidence from query plans. Do not run write statements or migrations against a shared database.',
    ),
  ],
  defaults: [
    ul([
      `Get the plan with ${code('EXPLAIN')} on a development or replica database. Use ${code('EXPLAIN ANALYZE')} only for ${code('SELECT')}, because it executes the statement. For a write, wrap ${code('EXPLAIN ANALYZE')} in a transaction and roll back, and only on a disposable database.`,
      'Escape hatch: with no database access, review statically and mark every performance finding as unverified.',
    ]),
  ],
  workflow: [
    ol([
      '**Collect.** Find the queries, including those an ORM generates (enable query logging for the code path).',
      '**Plan.** Run EXPLAIN for each. Look for sequential scans on large tables, row estimates far from actual rows, sorts that spill to disk, and nested loops over big inputs.',
      '**Indexes.** Match each index to the filter, join and sort columns. Column order follows equality first, then range. Check that an index is not already covered by a longer one.',
      `**Access patterns.** Look for N+1 (a query inside a loop or per-row lazy load), ${code('SELECT *')}, unbounded result sets, and offset pagination on deep pages.`,
      '**Transactions.** Check scope and locking (below).',
      '**Migrations.** Check safety (below).',
      `**Report.** ${code('severity | path:line | problem | evidence | fix')}.`,
    ]),
    section(
      'Transactions and locking',
      ul([
        'No network call, user wait or slow work inside a transaction.',
        'Concurrent updates to the same rows take locks in a consistent order.',
        `Read-modify-write needs ${code('SELECT ... FOR UPDATE')}, an atomic ${code('UPDATE')}, or a version check.`,
        'Retry on deadlock and serialization errors.',
      ]),
    ),
    section(
      'Migrations',
      ul([
        `Adding an index on a live table uses the engine's non-blocking form (for example ${code('CREATE INDEX CONCURRENTLY')} in PostgreSQL, which cannot run in a transaction).`,
        `Adding a column with a default, adding a ${code('NOT NULL')}, adding a constraint and changing a column type can rewrite or lock the table, depending on engine and version. Check the engine's documentation for the version in use.`,
        'Split destructive changes: deploy code that stops using the column, then drop it.',
        'Backfill in batches outside the migration transaction.',
        'Every migration has a tested rollback, or states that it is irreversible.',
      ]),
    ),
  ],
  validation: [
    p(
      'Before you report, check that each performance finding cites a plan line or is marked unverified, and that each migration finding names the lock it takes.',
    ),
  ],
  gotchas: [
    ul([
      'Plans on a tiny development table choose sequential scans. Do not call an index useless from such a plan. Check row counts and statistics first.',
      `A function or cast on an indexed column (${code('lower(email)')}, comparing text to integer) blocks the index unless an expression index exists.`,
      `${code("LIKE '%x'")} cannot use a B-tree index.`,
      'Any value built into SQL by string concatenation or formatting is an injection finding. Identifiers cannot be parameters: validate them against an allowlist.',
      `${code('NOT IN')} with a nullable subquery returns no rows. Use ${code('NOT EXISTS')}.`,
      'More indexes slow writes. Do not add one per query without checking write load.',
    ]),
  ],
});
