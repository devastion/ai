/* oxlint-disable vitest/prefer-strict-boolean-matchers -- it contradicts prefer-to-be-truthy and prefer-to-be-falsy */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTracker, realFs } from '../src/tracker.ts';
import type { Tracker } from '../src/tracker.ts';

const MB = 1024 * 1024;
let dir = '';

function file(name: string, content: string, mtimeSec?: number): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  if (mtimeSec !== undefined) {
    utimesSync(path, mtimeSec, mtimeSec);
  }
  return path;
}

function make(maxFiles = 1000): Tracker {
  return createTracker(realFs, { maxFiles, maxBytes: 5 * MB });
}

describe('tracker', () => {
  beforeEach(() => {
    const made = mkdtempSync(join(tmpdir(), 'edit-safety-'));
    dir = realpathSync(made);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports untracked, then unchanged after a read', () => {
    const tracker = make();
    const path = file('a.ts', 'one');

    expect(tracker.inspect(path).state).toBe('untracked');

    tracker.record(path, 'read');

    expect(tracker.inspect(path).state).toBe('unchanged');
  });

  it('reports an outside change, then unchanged after a re-read', () => {
    const tracker = make();
    const path = file('a.ts', 'one');
    tracker.record(path, 'read');
    file('a.ts', 'two');

    expect(tracker.inspect(path).state).toBe('outside');

    tracker.record(path, 'read');

    expect(tracker.inspect(path).state).toBe('unchanged');
  });

  it('marks a change made by bash and keeps the old state', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'read');
    tracker.beginBash('1');
    file('a.ts', 'two!', 2000);
    tracker.afterBash('1', 'prettier --write a.ts');
    const inspection = tracker.inspect(path);

    expect(inspection.state).toBe('bash');
    expect(inspection.bashCommand).toBe('prettier --write a.ts');
  });

  it('treats a change after the bash change as outside', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'read');
    tracker.beginBash('1');
    file('a.ts', 'two!', 2000);
    tracker.afterBash('1', 'fmt');
    file('a.ts', 'three', 3000);

    expect(tracker.inspect(path).state).toBe('outside');
  });

  it('ignores a file that bash only touched', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'read');
    tracker.beginBash('1');
    utimesSync(path, 2000, 2000);
    tracker.afterBash('1', 'touch a.ts');

    expect(tracker.inspect(path).state).toBe('unchanged');
  });

  it('keeps a file that already differed when bash started as an outside change', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'read');
    file('a.ts', 'edited', 2000);
    tracker.beginBash('1');
    file('a.ts', 'edited by bash too', 3000);
    tracker.afterBash('1', 'pnpm test');

    expect(tracker.inspect(path).state).toBe('outside');
  });

  it('marks nothing for a bash call that never began', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'read');
    file('a.ts', 'two!', 2000);
    tracker.afterBash('unknown', 'fmt');

    expect(tracker.inspect(path).state).toBe('outside');
  });

  it('does not track a directory', () => {
    const tracker = make();
    tracker.record(dir, 'read');

    expect(tracker.has(dir)).toBeFalsy();
  });

  it('drops a file whose bytes exceed the limit although stat said otherwise', () => {
    const fake = createTracker(
      {
        stat: () => ({ mtimeMs: 1, size: 3, isFile: true }),
        read: () => new Uint8Array(20),
        realpath: (path) => path,
      },
      { maxFiles: 10, maxBytes: 10 },
    );
    fake.record('/x', 'read');

    expect(fake.has('/x')).toBeFalsy();
  });

  it('does not attribute an outside change to bash when bash did not run', () => {
    const tracker = make();
    const path = file('a.ts', 'one', 1000);
    tracker.record(path, 'self');
    file('a.ts', 'edited', 2000);

    expect(tracker.inspect(path).state).toBe('outside');
  });

  it('does not track a file over the size limit', () => {
    const tracker = createTracker(realFs, { maxFiles: 10, maxBytes: 10 });
    const path = file('big.bin', 'x'.repeat(11));
    tracker.record(path, 'read');

    expect(tracker.has(path)).toBeFalsy();
    expect(tracker.inspect(path).state).toBe('untracked');
  });

  it('evicts the least recently used file past the cap', () => {
    const tracker = make(3);
    const paths = ['a', 'b', 'c', 'd'].map((name) => file(name, name));
    tracker.record(paths[0] ?? '', 'read');
    tracker.record(paths[1] ?? '', 'read');
    tracker.record(paths[2] ?? '', 'read');
    // a becomes the most recently used
    tracker.inspect(paths[0] ?? '');
    tracker.record(paths[3] ?? '', 'read');

    expect(tracker.size()).toBe(3);
    expect(tracker.has(paths[1] ?? '')).toBeFalsy();
    expect(tracker.has(paths[0] ?? '')).toBeTruthy();
  });

  it('resolves relative paths and symlinks, and returns undefined for a missing file', () => {
    const tracker = make();
    const path = file('a.ts', 'one');
    mkdirSync(join(dir, 'sub'));
    symlinkSync(path, join(dir, 'sub', 'link.ts'));

    expect(tracker.resolvePath(dir, 'sub/link.ts')).toBe(path);
    expect(tracker.resolvePath(dir, 'nope.ts')).toBeUndefined();
  });
});
