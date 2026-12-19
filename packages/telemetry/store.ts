import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { asRecord } from '@devastion/shared/json';

import type { StoredRun } from './session.ts';
import type { RunTokens } from './tracing.ts';

export type RunSummary = {
  count: number;
  cost: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  durationMs: number;
  since: number | null;
};

export function dataDirectory() {
  const base =
    process.env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
  return join(base, 'pi');
}

// Subagent children set this so their usage is recorded once, on the parent's
// dispatch row, instead of again as separate model and tool rows.
export function storeEnabled(): boolean {
  return process.env.PI_TELEMETRY_STORE !== '0';
}

function numberField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function nullableNumberField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

export class TelemetryStore {
  private readonly db: DatabaseSync;

  constructor() {
    const directory = dataDirectory();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(directory, 'telemetry.sqlite'), {
      timeout: 1000,
    });
    this.db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 1000;',
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        session_id TEXT NOT NULL,
        cwd TEXT NOT NULL,
        operation TEXT NOT NULL,
        label TEXT,
        outcome TEXT NOT NULL,
        duration_ms REAL NOT NULL,
        provider TEXT,
        model TEXT,
        cost REAL,
        cost_source TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        cache_read_tokens INTEGER,
        cache_write_tokens INTEGER,
        total_tokens INTEGER,
        failure_category TEXT
      );
      CREATE INDEX IF NOT EXISTS runs_timestamp ON runs(timestamp);
      CREATE INDEX IF NOT EXISTS runs_session ON runs(session_id);
    `);
    const columns = this.db.prepare('PRAGMA table_info(runs)').all();
    if (
      !columns.some((column) => asRecord(column)?.name === 'failure_category')
    ) {
      this.db.exec('ALTER TABLE runs ADD COLUMN failure_category TEXT');
    }
    this.db.exec('PRAGMA busy_timeout = 1000;');
  }

  record(run: StoredRun) {
    const tokens: RunTokens | undefined = run.tokens;
    try {
      this.db
        .prepare(
          `
        INSERT INTO runs (
          timestamp, session_id, cwd, operation, label, outcome, duration_ms,
          provider, model, cost, cost_source, input_tokens, output_tokens,
          cache_read_tokens, cache_write_tokens, total_tokens, failure_category
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          run.timestamp,
          run.sessionId,
          run.cwd,
          run.operation,
          run.label ?? null,
          run.outcome,
          run.durationMs,
          run.details?.provider ?? null,
          run.details?.model ?? null,
          run.details?.cost ?? null,
          run.details?.source ?? null,
          tokens?.input ?? null,
          tokens?.output ?? null,
          tokens?.cache_read ?? null,
          tokens?.cache_write ?? null,
          tokens?.total ?? null,
          run.failureCategory ?? null,
        );
    } catch {
      // Telemetry writes are best-effort; a failed insert must not break the run.
    }
  }

  summary(since: number | null = null): RunSummary {
    const row =
      asRecord(
        this.db
          .prepare(
            `
        SELECT COUNT(*) AS count, COALESCE(SUM(cost), 0) AS cost,
          COALESCE(SUM(input_tokens), 0) AS input,
          COALESCE(SUM(output_tokens), 0) AS output,
          COALESCE(SUM(cache_read_tokens), 0) AS cacheRead,
          COALESCE(SUM(cache_write_tokens), 0) AS cacheWrite,
          COALESCE(SUM(duration_ms), 0) AS durationMs, MIN(timestamp) AS since
        FROM runs WHERE (? IS NULL OR timestamp >= ?)
      `,
          )
          .get(since, since),
      ) ?? {};
    return {
      count: numberField(row, 'count'),
      cost: numberField(row, 'cost'),
      input: numberField(row, 'input'),
      output: numberField(row, 'output'),
      cacheRead: numberField(row, 'cacheRead'),
      cacheWrite: numberField(row, 'cacheWrite'),
      durationMs: numberField(row, 'durationMs'),
      since: nullableNumberField(row, 'since'),
    } satisfies RunSummary;
  }

  recent(limit = 12) {
    const rows = this.db
      .prepare(
        `
      SELECT timestamp, operation, label, outcome, duration_ms AS durationMs,
        provider, model, cost, input_tokens AS input, output_tokens AS output
      FROM runs ORDER BY timestamp DESC, id DESC LIMIT ?
    `,
      )
      .all(limit);
    return rows.flatMap((row) => {
      const value = asRecord(row);
      if (!value) {
        return [];
      }
      const operation = stringField(value, 'operation');
      const outcome = stringField(value, 'outcome');
      if (!operation || !outcome) {
        return [];
      }
      return [
        {
          timestamp: numberField(value, 'timestamp'),
          operation,
          label: stringField(value, 'label') ?? null,
          outcome,
          durationMs: numberField(value, 'durationMs'),
          provider: stringField(value, 'provider') ?? null,
          model: stringField(value, 'model') ?? null,
          cost: nullableNumberField(value, 'cost'),
          input: nullableNumberField(value, 'input'),
          output: nullableNumberField(value, 'output'),
        },
      ];
    });
  }

  friction(cwd: string, since?: number) {
    const rows = this.db
      .prepare(
        `
      SELECT operation, outcome, COUNT(*) AS count
      FROM runs WHERE cwd = ? AND (? IS NULL OR timestamp >= ?)
      GROUP BY operation, outcome ORDER BY operation, outcome
    `,
      )
      .all(cwd, since ?? null, since ?? null);
    return rows.flatMap((row: unknown) => {
      const value = asRecord(row);
      if (!value) {
        return [];
      }
      return typeof value.operation === 'string' &&
        typeof value.outcome === 'string' &&
        typeof value.count === 'number'
        ? [
            {
              operation: value.operation,
              outcome: value.outcome,
              count: value.count,
            },
          ]
        : [];
    });
  }

  failureCategories(
    cwd: string,
    since: number,
    until = Number.MAX_SAFE_INTEGER,
  ) {
    const rows = this.db
      .prepare(
        "SELECT failure_category AS category, COUNT(*) AS count FROM runs WHERE cwd = ? AND operation = 'tool' AND outcome = 'error' AND timestamp >= ? AND timestamp < ? AND failure_category IS NOT NULL GROUP BY failure_category ORDER BY count DESC, category",
      )
      .all(cwd, since, until);
    return rows.flatMap((row: unknown) => {
      const value = asRecord(row);
      return typeof value?.category === 'string' &&
        typeof value.count === 'number'
        ? [{ category: value.category, count: value.count }]
        : [];
    });
  }

  // Model requests and subagent dispatches are the only rows that carry spend.
  spendBetween(sessionId: string, since: number, until: number) {
    const row =
      asRecord(
        this.db
          .prepare(
            "SELECT COALESCE(SUM(cost), 0) AS cost, COALESCE(SUM(total_tokens), 0) AS tokens FROM runs WHERE session_id = ? AND operation IN ('model.request', 'subagent') AND timestamp >= ? AND timestamp <= ?",
          )
          .get(sessionId, since, until),
      ) ?? {};
    return {
      cost: numberField(row, 'cost'),
      tokens: numberField(row, 'tokens'),
    };
  }

  cacheUsage(cwd: string, since: number) {
    const row =
      asRecord(
        this.db
          .prepare(
            "SELECT COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(cache_read_tokens), 0) AS cacheRead, COALESCE(SUM(cache_write_tokens), 0) AS cacheWrite, COUNT(*) AS requests FROM runs WHERE cwd = ? AND operation = 'model.request' AND timestamp >= ? AND (input_tokens IS NOT NULL OR cache_read_tokens IS NOT NULL OR cache_write_tokens IS NOT NULL)",
          )
          .get(cwd, since),
      ) ?? {};
    return {
      input: numberField(row, 'input'),
      cacheRead: numberField(row, 'cacheRead'),
      cacheWrite: numberField(row, 'cacheWrite'),
      requests: numberField(row, 'requests'),
    };
  }

  close() {
    this.db.close();
  }
}
