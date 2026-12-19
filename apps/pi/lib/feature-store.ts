import { chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';

import { asRecord } from '@devastion/shared/json';
import { dataDirectory } from '@devastion/telemetry/store';

import type { StepStatus } from './plan.ts';

type FeatureStatus = 'active' | 'paused' | 'done' | 'archived';
export type Kind = 'feature' | 'issue';

export interface Feature {
  id: number;
  cwd: string;
  title: string;
  idea: string;
  stage: string;
  status: FeatureStatus;
  sessionId: string | null;
  handoff: boolean;
  openspecChange: string | null;
  kind: Kind;
  evidenceRequired: boolean;
  workspace: string | null;
  branch: string | null;
  baseRev: string | null;
  targetBranch: string | null;
  integratedRev: string | null;
  closeReason: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Artifact {
  version: number;
  body: string;
  createdAt: number;
}

export interface Step {
  position: number;
  title: string;
  status: StepStatus;
  note: string | null;
}

export interface StageRun {
  id: number;
  stage: string;
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
}

export interface Spend {
  cost: number;
  tokens: number;
}

// Adds up spend per stage in first-seen order. A run still open counts up to `now`.
export function spendByStage(
  runs: ReadonlyArray<StageRun>,
  spendOf: (window: {
    sessionId: string;
    since: number;
    until: number;
  }) => Spend,
  now = Date.now(),
): Array<{ stage: string; spend: Spend }> {
  const totals = new Map<string, Spend>();
  for (const run of runs) {
    const spend = spendOf({
      sessionId: run.sessionId,
      since: run.startedAt,
      until: run.endedAt ?? now,
    });
    const total = totals.get(run.stage) ?? { cost: 0, tokens: 0 };
    totals.set(run.stage, {
      cost: total.cost + spend.cost,
      tokens: total.tokens + spend.tokens,
    });
  }
  return [...totals].map(([stage, spend]) => ({ stage, spend }));
}

const schemaVersion = 3;
// A lease whose owner has not renewed it for this long belongs to a session
// that closed or stopped responding without a clean shutdown.
export const leaseTtlMs = 90_000;
const maxTitle = 80;
const featureStatuses = new Set<string>([
  'active',
  'paused',
  'done',
  'archived',
]);
const stepStatuses = new Set<string>([
  'pending',
  'active',
  'done',
  'blocked',
  'skipped',
]);

function isFeatureStatus(value: string): value is FeatureStatus {
  return featureStatuses.has(value);
}

function isStepStatus(value: string): value is StepStatus {
  return stepStatuses.has(value);
}

function isKind(value: string): value is Kind {
  return value === 'feature' || value === 'issue';
}

const schema = `
  CREATE TABLE features (
    id INTEGER PRIMARY KEY,
    cwd TEXT NOT NULL,
    title TEXT NOT NULL,
    idea TEXT NOT NULL,
    stage TEXT NOT NULL,
    status TEXT NOT NULL,
    session_id TEXT,
    handoff INTEGER NOT NULL DEFAULT 0,
    openspec_change TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX features_cwd ON features(cwd, status);
  CREATE INDEX features_session ON features(session_id);
  CREATE TABLE artifacts (
    id INTEGER PRIMARY KEY,
    feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    version INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (feature_id, kind, version)
  );
  CREATE TABLE steps (
    feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (feature_id, position)
  );
  CREATE TABLE stage_runs (
    id INTEGER PRIMARY KEY,
    feature_id INTEGER NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    stage TEXT NOT NULL,
    session_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
  );
  CREATE INDEX stage_runs_feature ON stage_runs(feature_id);
`;

export interface FeaturePatch {
  title?: string;
  stage?: string;
  status?: FeatureStatus;
  sessionId?: string | null;
  handoff?: boolean;
  openspecChange?: string | null;
  kind?: Kind;
  workspace?: string | null;
  branch?: string | null;
  baseRev?: string | null;
  targetBranch?: string | null;
  integratedRev?: string | null;
  closeReason?: string | null;
}

function text(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') {
    throw new Error(`Feature store row has invalid ${key}.`);
  }
  return value;
}

function nullableText(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'string' ? value : null;
}

function integer(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`Feature store row has invalid ${key}.`);
  }
  return value;
}

function nullableInteger(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'number' ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  const parsed = asRecord(value);
  if (!parsed) {
    throw new Error('Feature store returned an unexpected row.');
  }
  return parsed;
}

function featureOf(value: unknown): Feature {
  const row = record(value);
  const status = text(row, 'status');
  if (!isFeatureStatus(status)) {
    throw new Error('Feature store row has an unknown status.');
  }
  const kind = text(row, 'kind');
  if (!isKind(kind)) {
    throw new Error('Feature store row has an unknown kind.');
  }
  return {
    id: integer(row, 'id'),
    cwd: text(row, 'cwd'),
    title: text(row, 'title'),
    idea: text(row, 'idea'),
    stage: text(row, 'stage'),
    status,
    sessionId: nullableText(row, 'session_id'),
    handoff: integer(row, 'handoff') === 1,
    openspecChange: nullableText(row, 'openspec_change'),
    kind,
    evidenceRequired: integer(row, 'evidence_required') === 1,
    workspace: nullableText(row, 'workspace'),
    branch: nullableText(row, 'branch'),
    baseRev: nullableText(row, 'base_rev'),
    targetBranch: nullableText(row, 'target_branch'),
    integratedRev: nullableText(row, 'integrated_rev'),
    closeReason: nullableText(row, 'close_reason'),
    createdAt: integer(row, 'created_at'),
    updatedAt: integer(row, 'updated_at'),
  };
}

function stepOf(value: unknown): Step {
  const row = record(value);
  const status = text(row, 'status');
  if (!isStepStatus(status)) {
    throw new Error('Feature store row has an unknown step status.');
  }
  return {
    position: integer(row, 'position'),
    title: text(row, 'title'),
    status,
    note: nullableText(row, 'note'),
  };
}

export class FeatureStore {
  private readonly db: DatabaseSync;

  constructor(path = join(dataDirectory(), 'features.sqlite')) {
    if (path !== ':memory:') {
      mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(path, { timeout: 1000 });
    this.db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;',
    );
    if (path !== ':memory:') {
      chmodSync(path, 0o600);
    }
    this.migrate();
  }

  private migrate() {
    const version = integer(
      record(this.db.prepare('PRAGMA user_version').get()),
      'user_version',
    );
    if (version > schemaVersion) {
      throw new Error(
        `Feature database schema ${version} is newer than this Pi build.`,
      );
    }
    if (version === schemaVersion) {
      return;
    }
    this.transaction(() => {
      if (version < 1) {
        this.db.exec(schema);
      }
      if (version < 2) {
        this.db.exec(
          'ALTER TABLE features ADD COLUMN lease_session TEXT; ALTER TABLE features ADD COLUMN lease_at INTEGER;',
        );
      }
      // Rows from before v3 stay features without evidence gating.
      if (version < 3) {
        this.db.exec(
          `ALTER TABLE features ADD COLUMN kind TEXT NOT NULL DEFAULT 'feature';
           ALTER TABLE features ADD COLUMN evidence_required INTEGER NOT NULL DEFAULT 0;
           ALTER TABLE features ADD COLUMN workspace TEXT;
           ALTER TABLE features ADD COLUMN branch TEXT;
           ALTER TABLE features ADD COLUMN base_rev TEXT;
           ALTER TABLE features ADD COLUMN target_branch TEXT;
           ALTER TABLE features ADD COLUMN integrated_rev TEXT;
           ALTER TABLE features ADD COLUMN close_reason TEXT;
           CREATE INDEX features_workspace ON features(workspace);`,
        );
      }
      this.db.exec(`PRAGMA user_version = ${schemaVersion}`);
    });
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  create(input: {
    cwd: string;
    idea: string;
    stage: string;
    sessionId: string | null;
    kind?: Kind;
  }): Feature {
    const now = Date.now();
    const title = input.idea.trim().replaceAll(/\s+/gu, ' ').slice(0, maxTitle);
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO features (cwd, title, idea, stage, status, session_id, handoff, kind, evidence_required, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', ?, 0, ?, 1, ?, ?)`,
      )
      .run(
        input.cwd,
        title,
        input.idea,
        input.stage,
        input.sessionId,
        input.kind ?? 'feature',
        now,
        now,
      );
    return this.require(Number(lastInsertRowid));
  }

  get(id: number): Feature | undefined {
    const row = this.db.prepare('SELECT * FROM features WHERE id = ?').get(id);
    return row === undefined ? undefined : featureOf(row);
  }

  private require(id: number): Feature {
    const feature = this.get(id);
    if (!feature) {
      throw new Error(`Feature #${id} does not exist.`);
    }
    return feature;
  }

  // `real` is the resolved cwd: issue rows store resolved paths, older
  // feature rows store the cwd as Pi reported it.
  list(
    cwd: string,
    {
      archived = false,
      kind = 'feature',
      real = cwd,
    }: { archived?: boolean; kind?: Kind; real?: string } = {},
  ): Array<Feature> {
    return this.db
      .prepare(
        `SELECT * FROM features
         WHERE (cwd = ? OR cwd = ? OR workspace = ?) AND kind = ? AND (? = 1 OR status != 'archived')
         ORDER BY updated_at DESC, id DESC`,
      )
      .all(cwd, real, real, kind, archived ? 1 : 0)
      .map(featureOf);
  }

  // Done issues are excluded so a later session in the worktree cannot reopen them.
  byWorkspace(real: string): Feature | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM features
         WHERE workspace = ? AND kind = 'issue' AND status NOT IN ('archived', 'done')
         ORDER BY updated_at DESC, id DESC LIMIT 1`,
      )
      .get(real);
    return row === undefined ? undefined : featureOf(row);
  }

  bySession(sessionId: string): Feature | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM features WHERE session_id = ? AND status != 'archived'
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(sessionId);
    return row === undefined ? undefined : featureOf(row);
  }

  update(id: number, patch: FeaturePatch): Feature {
    const sets: Array<string> = [];
    const values: Array<SQLInputValue> = [];
    const set = (column: string, value: SQLInputValue) => {
      sets.push(`${column} = ?`);
      values.push(value);
    };
    if (patch.title !== undefined) {
      set('title', patch.title);
    }
    if (patch.stage !== undefined) {
      set('stage', patch.stage);
    }
    if (patch.status !== undefined) {
      set('status', patch.status);
    }
    if (patch.sessionId !== undefined) {
      set('session_id', patch.sessionId);
    }
    if (patch.handoff !== undefined) {
      set('handoff', patch.handoff ? 1 : 0);
    }
    if (patch.openspecChange !== undefined) {
      set('openspec_change', patch.openspecChange);
    }
    if (patch.kind !== undefined) {
      set('kind', patch.kind);
    }
    if (patch.workspace !== undefined) {
      set('workspace', patch.workspace);
    }
    if (patch.branch !== undefined) {
      set('branch', patch.branch);
    }
    if (patch.baseRev !== undefined) {
      set('base_rev', patch.baseRev);
    }
    if (patch.targetBranch !== undefined) {
      set('target_branch', patch.targetBranch);
    }
    if (patch.integratedRev !== undefined) {
      set('integrated_rev', patch.integratedRev);
    }
    if (patch.closeReason !== undefined) {
      set('close_reason', patch.closeReason);
    }
    set('updated_at', Date.now());
    this.db
      .prepare(`UPDATE features SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values, id);
    return this.require(id);
  }

  pendingHandoff(cwd: string, real = cwd): Feature | undefined {
    const row = this.db
      .prepare(
        'SELECT * FROM features WHERE (cwd = ? OR cwd = ? OR workspace = ?) AND handoff = 1 ORDER BY updated_at DESC LIMIT 1',
      )
      .get(cwd, real, real);
    return row === undefined ? undefined : featureOf(row);
  }

  // Atomically takes the lease unless another live session holds it.
  claim(id: number, sessionId: string, now = Date.now()): boolean {
    const { changes } = this.db
      .prepare(
        `UPDATE features SET lease_session = ?, lease_at = ?, session_id = ?, updated_at = ?
         WHERE id = ? AND (lease_session IS NULL OR lease_session = ? OR lease_at IS NULL OR lease_at < ?)`,
      )
      .run(sessionId, now, sessionId, now, id, sessionId, now - leaseTtlMs);
    return changes === 1;
  }

  renew(id: number, sessionId: string, now = Date.now()): void {
    this.db
      .prepare(
        'UPDATE features SET lease_at = ? WHERE id = ? AND lease_session = ?',
      )
      .run(now, id, sessionId);
  }

  release(id: number, sessionId: string): void {
    this.db
      .prepare(
        'UPDATE features SET lease_session = NULL, lease_at = NULL WHERE id = ? AND lease_session = ?',
      )
      .run(id, sessionId);
  }

  heldElsewhere(id: number, sessionId: string, now = Date.now()): boolean {
    const row = record(
      this.db
        .prepare(
          'SELECT COUNT(*) AS held FROM features WHERE id = ? AND lease_session IS NOT NULL AND lease_session != ? AND lease_at >= ?',
        )
        .get(id, sessionId, now - leaseTtlMs),
    );
    return integer(row, 'held') > 0;
  }

  claimHandoff(id: number): boolean {
    const { changes } = this.db
      .prepare('UPDATE features SET handoff = 0 WHERE id = ? AND handoff = 1')
      .run(id);
    return changes === 1;
  }

  addArtifact(featureId: number, kind: string, body: string): number {
    return this.transaction(() => {
      const { next } = record(
        this.db
          .prepare(
            'SELECT COALESCE(MAX(version), 0) + 1 AS next FROM artifacts WHERE feature_id = ? AND kind = ?',
          )
          .get(featureId, kind),
      );
      const version = integer({ next }, 'next');
      this.db
        .prepare(
          'INSERT INTO artifacts (feature_id, kind, version, body, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(featureId, kind, version, body, Date.now());
      return version;
    });
  }

  latestArtifact(featureId: number, kind: string): Artifact | undefined {
    const row = this.db
      .prepare(
        'SELECT version, body, created_at FROM artifacts WHERE feature_id = ? AND kind = ? ORDER BY version DESC LIMIT 1',
      )
      .get(featureId, kind);
    if (row === undefined) {
      return undefined;
    }
    const value = record(row);
    return {
      version: integer(value, 'version'),
      body: text(value, 'body'),
      createdAt: integer(value, 'created_at'),
    };
  }

  artifactVersions(featureId: number, kind: string): Array<Artifact> {
    return this.db
      .prepare(
        'SELECT version, body, created_at FROM artifacts WHERE feature_id = ? AND kind = ? ORDER BY version',
      )
      .all(featureId, kind)
      .map((row) => {
        const value = record(row);
        return {
          version: integer(value, 'version'),
          body: text(value, 'body'),
          createdAt: integer(value, 'created_at'),
        };
      });
  }

  replaceSteps(featureId: number, titles: ReadonlyArray<string>): void {
    this.transaction(() => {
      const now = Date.now();
      this.db.prepare('DELETE FROM steps WHERE feature_id = ?').run(featureId);
      const insert = this.db.prepare(
        "INSERT INTO steps (feature_id, position, title, status, note, updated_at) VALUES (?, ?, ?, 'pending', NULL, ?)",
      );
      titles.forEach((title, index) => {
        insert.run(featureId, index + 1, title, now);
      });
    });
  }

  steps(featureId: number): Array<Step> {
    return this.db
      .prepare(
        'SELECT position, title, status, note FROM steps WHERE feature_id = ? ORDER BY position',
      )
      .all(featureId)
      .map(stepOf);
  }

  setStepStatus(
    featureId: number,
    position: number,
    status: StepStatus,
    note: string | null = null,
  ): void {
    this.db
      .prepare(
        'UPDATE steps SET status = ?, note = ?, updated_at = ? WHERE feature_id = ? AND position = ?',
      )
      .run(status, note, Date.now(), featureId, position);
  }

  openStageRun(featureId: number, stage: string, sessionId: string): number {
    const { lastInsertRowid } = this.db
      .prepare(
        'INSERT INTO stage_runs (feature_id, stage, session_id, started_at) VALUES (?, ?, ?, ?)',
      )
      .run(featureId, stage, sessionId, Date.now());
    return Number(lastInsertRowid);
  }

  closeStageRun(id: number): void {
    this.db
      .prepare(
        'UPDATE stage_runs SET ended_at = ? WHERE id = ? AND ended_at IS NULL',
      )
      .run(Date.now(), id);
  }

  stageRuns(featureId: number): Array<StageRun> {
    return this.db
      .prepare(
        'SELECT id, stage, session_id, started_at, ended_at FROM stage_runs WHERE feature_id = ? ORDER BY id',
      )
      .all(featureId)
      .map((row) => {
        const value = record(row);
        return {
          id: integer(value, 'id'),
          stage: text(value, 'stage'),
          sessionId: text(value, 'session_id'),
          startedAt: integer(value, 'started_at'),
          endedAt: nullableInteger(value, 'ended_at'),
        };
      });
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM features WHERE id = ?').run(id);
  }

  close(): void {
    this.db.close();
  }
}
