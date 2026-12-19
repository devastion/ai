import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { FeatureStore } from '../../lib/feature-store.ts';

function databasePath(): string {
  return join(mkdtempSync(join(tmpdir(), 'features-')), 'features.sqlite');
}

describe('FeatureStore v3', () => {
  it('migrates v2 rows to features without evidence', () => {
    const path = databasePath();
    const db = new DatabaseSync(path);
    db.exec(`CREATE TABLE features (id INTEGER PRIMARY KEY, cwd TEXT NOT NULL, title TEXT NOT NULL, idea TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL, session_id TEXT, handoff INTEGER NOT NULL DEFAULT 0, openspec_change TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, lease_session TEXT, lease_at INTEGER);
      INSERT INTO features (cwd, title, idea, stage, status, created_at, updated_at) VALUES ('/repo', 'Old', 'Old', 'verify', 'paused', 1, 1);
      PRAGMA user_version = 2;`);
    db.close();
    const store = new FeatureStore(path);
    expect(store.list('/repo')[0]).toMatchObject({
      kind: 'feature',
      evidenceRequired: false,
      workspace: null,
      stage: 'verify',
    });
    store.close();
  });

  it('filters by kind and finds issues by exact workspace', () => {
    const store = new FeatureStore(':memory:');
    store.create({ cwd: '/repo', idea: 'f', stage: 'idea', sessionId: null });
    const issue = store.create({
      cwd: '/repo',
      idea: 'i',
      stage: 'issue',
      sessionId: null,
      kind: 'issue',
    });
    expect(issue).toMatchObject({ kind: 'issue', evidenceRequired: true });
    expect(store.list('/repo').map((item) => item.kind)).toEqual(['feature']);
    store.update(issue.id, { workspace: '/wt/issue-1', stage: 'plan' });
    expect(store.byWorkspace('/wt/issue-1')?.id).toBe(issue.id);
    expect(store.byWorkspace('/wt/issue-1-2')).toBeUndefined();
    expect(
      store.list('/wt/issue-1', { kind: 'issue' }).map((item) => item.id),
    ).toEqual([issue.id]);
    store.update(issue.id, { status: 'archived', closeReason: 'duplicate' });
    expect(store.byWorkspace('/wt/issue-1')).toBeUndefined();
    expect(store.get(issue.id)?.closeReason).toBe('duplicate');
    store.close();
  });

  it('refuses a newer schema', () => {
    const path = databasePath();
    const db = new DatabaseSync(path);
    db.exec('PRAGMA user_version = 4');
    db.close();
    expect(() => new FeatureStore(path)).toThrow(/newer than this Pi build/u);
  });
});
