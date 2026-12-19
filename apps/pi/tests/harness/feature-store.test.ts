import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { FeatureStore, leaseTtlMs } from '../../lib/feature-store.ts';

let directory: string;
let path: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'feature-store-'));
  path = join(directory, 'features.sqlite');
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function create(store: FeatureStore, cwd = '/repo', idea = 'Add a budget') {
  return store.create({ cwd, idea, stage: 'idea', sessionId: null });
}

test('creates features with a normalized title and lists them per working directory', () => {
  const store = new FeatureStore(path);
  const first = create(store, '/repo', '  Add   a\nbudget  ');
  create(store, '/other', 'Elsewhere');
  expect(first.title).toBe('Add a budget');
  expect(first.status).toBe('active');
  expect(store.list('/repo').map((feature) => feature.id)).toEqual([first.id]);
  store.close();
});

test('archived features are hidden unless requested', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.update(feature.id, { status: 'archived' });
  expect(store.list('/repo')).toEqual([]);
  expect(store.list('/repo', { archived: true })).toHaveLength(1);
  store.close();
});

test('keeps every artifact revision and returns the latest', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  expect(store.addArtifact(feature.id, 'specs', 'v1 body')).toBe(1);
  expect(store.addArtifact(feature.id, 'specs', 'v2 body')).toBe(2);
  expect(store.addArtifact(feature.id, 'idea', 'idea body')).toBe(1);
  expect(store.latestArtifact(feature.id, 'specs')?.body).toBe('v2 body');
  expect(
    store.artifactVersions(feature.id, 'specs').map((item) => item.version),
  ).toEqual([1, 2]);
  store.close();
});

test('replaces steps and updates their status with a note', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.replaceSteps(feature.id, ['Add setting', 'Track cost']);
  store.setStepStatus(feature.id, 2, 'blocked', 'API differs');
  expect(store.steps(feature.id)).toEqual([
    { position: 1, title: 'Add setting', status: 'pending', note: null },
    {
      position: 2,
      title: 'Track cost',
      status: 'blocked',
      note: 'API differs',
    },
  ]);
  store.replaceSteps(feature.id, ['Only step']);
  expect(store.steps(feature.id).map((step) => step.title)).toEqual([
    'Only step',
  ]);
  store.close();
});

test('claims a handoff exactly once', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.update(feature.id, { handoff: true });
  expect(store.pendingHandoff('/repo')?.id).toBe(feature.id);
  expect(store.pendingHandoff('/other')).toBeUndefined();
  expect(store.claimHandoff(feature.id)).toBe(true);
  expect(store.claimHandoff(feature.id)).toBe(false);
  expect(store.pendingHandoff('/repo')).toBeUndefined();
  expect(store.get(feature.id)?.handoff).toBe(false);
  store.close();
});

test('finds the feature bound to a session id', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.update(feature.id, { sessionId: 'session-a' });
  expect(store.bySession('session-a')?.id).toBe(feature.id);
  expect(store.bySession('session-b')).toBeUndefined();
  store.close();
});

test('records stage runs and closes each once', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  const run = store.openStageRun(feature.id, 'idea', 'session-a');
  store.closeStageRun(run);
  const endedAt = store.stageRuns(feature.id)[0]?.endedAt;
  store.closeStageRun(run);
  expect(store.stageRuns(feature.id)).toEqual([
    {
      id: run,
      stage: 'idea',
      sessionId: 'session-a',
      startedAt: expect.any(Number),
      endedAt,
    },
  ]);
  store.close();
});

test('deleting a feature removes its artifacts, steps and stage runs', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.addArtifact(feature.id, 'specs', 'body');
  store.replaceSteps(feature.id, ['one']);
  store.openStageRun(feature.id, 'idea', 'session-a');
  store.delete(feature.id);
  expect(store.get(feature.id)).toBeUndefined();
  expect(store.latestArtifact(feature.id, 'specs')).toBeUndefined();
  expect(store.steps(feature.id)).toEqual([]);
  expect(store.stageRuns(feature.id)).toEqual([]);
  store.close();
});

test('a lease is exclusive until released or until it expires', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  const t0 = 1_000_000;
  expect(store.claim(feature.id, 'a', t0)).toBe(true);
  expect(store.claim(feature.id, 'a', t0 + 1)).toBe(true);
  expect(store.claim(feature.id, 'b', t0 + 1)).toBe(false);
  expect(store.heldElsewhere(feature.id, 'b', t0 + 1)).toBe(true);
  expect(store.heldElsewhere(feature.id, 'a', t0 + 1)).toBe(false);

  store.renew(feature.id, 'a', t0 + leaseTtlMs - 10);
  expect(store.claim(feature.id, 'b', t0 + leaseTtlMs)).toBe(false);

  store.release(feature.id, 'a');
  expect(store.claim(feature.id, 'b', t0 + leaseTtlMs)).toBe(true);
  expect(store.get(feature.id)?.sessionId).toBe('b');
  store.close();
});

test('a stale lease from a crashed session is taken over after the ttl', () => {
  const store = new FeatureStore(path);
  const feature = create(store);
  store.claim(feature.id, 'crashed', 0);
  expect(store.heldElsewhere(feature.id, 'new', leaseTtlMs - 1)).toBe(true);
  expect(store.heldElsewhere(feature.id, 'new', leaseTtlMs + 1)).toBe(false);
  expect(store.claim(feature.id, 'new', leaseTtlMs + 1)).toBe(true);
  store.close();
});

test('migrates a version 1 database to the lease columns without losing rows', () => {
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE features (
      id INTEGER PRIMARY KEY, cwd TEXT NOT NULL, title TEXT NOT NULL,
      idea TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL,
      session_id TEXT, handoff INTEGER NOT NULL DEFAULT 0,
      openspec_change TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE artifacts (
      id INTEGER PRIMARY KEY, feature_id INTEGER NOT NULL, kind TEXT NOT NULL,
      version INTEGER NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL,
      UNIQUE (feature_id, kind, version)
    );
    CREATE TABLE steps (
      feature_id INTEGER NOT NULL, position INTEGER NOT NULL, title TEXT NOT NULL,
      status TEXT NOT NULL, note TEXT, updated_at INTEGER NOT NULL,
      PRIMARY KEY (feature_id, position)
    );
    CREATE TABLE stage_runs (
      id INTEGER PRIMARY KEY, feature_id INTEGER NOT NULL, stage TEXT NOT NULL,
      session_id TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER
    );
    INSERT INTO features (cwd, title, idea, stage, status, handoff, created_at, updated_at)
      VALUES ('/repo', 'Old', 'Old', 'idea', 'active', 0, 1, 1);
    PRAGMA user_version = 1;
  `);
  legacy.close();

  const store = new FeatureStore(path);
  const [feature] = store.list('/repo');
  expect(feature?.title).toBe('Old');
  expect(store.claim(feature?.id ?? 0, 'a')).toBe(true);
  store.close();
});

test('persists data across reopening the database', () => {
  const first = new FeatureStore(path);
  const feature = create(first);
  first.update(feature.id, { stage: 'plan' });
  first.addArtifact(feature.id, 'plan', 'detailed plan');
  first.close();

  const second = new FeatureStore(path);
  expect(second.get(feature.id)?.stage).toBe('plan');
  expect(second.latestArtifact(feature.id, 'plan')?.body).toBe('detailed plan');
  second.close();
});
