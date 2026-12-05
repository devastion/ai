import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetricsRecord } from '../src/record.ts';
import { createStore, MAX_BUFFER, readRecords, realFs } from '../src/store.ts';
import type { StoreFs } from '../src/store.ts';

function rec(n: number): MetricsRecord {
  return { v: 1, t: 't', session: 's', project: 'p', type: 'x', n };
}

function now(): Date {
  return new Date(2026, 4, 10, 12);
}

function noop(): void {
  // Warnings are not under test here.
}

function failingAppend(message: string): () => Promise<void> {
  return async () => {
    await Promise.resolve();
    throw new Error(message);
  };
}

describe('store', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'metrics-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('flushes the buffer to today’s file with one append', async () => {
    const store = createStore({ dir, fs: realFs, now, warn: noop });
    store.add(rec(1));
    store.add(rec(2));
    await store.flush();

    expect(store.size()).toBe(0);

    const text = await readFile(join(dir, '2026-05-10.jsonl'), 'utf8');
    const lines = text.trim().split('\n');
    const numbers = lines.map((l) => (JSON.parse(l) as { n: number }).n);

    expect(numbers).toStrictEqual([1, 2]);
  });

  it('keeps the buffer on a failed write and warns once', async () => {
    const warnings: string[] = [];
    const fs: StoreFs = {
      ...realFs,
      appendFile: failingAppend('disk full'),
    };
    const store = createStore({
      dir,
      fs,
      now,
      warn: (m) => {
        warnings.push(m);
      },
    });
    store.add(rec(1));
    await store.flush();
    store.add(rec(2));
    await store.flush();

    expect(store.size()).toBe(2);
    expect(warnings).toHaveLength(1);

    store.resetWarning();
    await store.flush();

    expect(warnings).toHaveLength(2);
  });

  it('drops the oldest records beyond the cap', async () => {
    const fs: StoreFs = {
      ...realFs,
      appendFile: failingAppend('no'),
    };
    const store = createStore({ dir, fs, now, warn: noop });
    for (let i = 0; i < MAX_BUFFER + 5; i += 1) {
      store.add(rec(i));
    }
    await store.flush();

    expect(store.size()).toBe(MAX_BUFFER);
  });

  it('deletes only its own day files older than the retention', async () => {
    const names = ['2026-01-01.jsonl', '2026-05-09.jsonl', 'notes.txt', '2020-01-01.json'];
    await Promise.all(
      names.map(async (name) => {
        await writeFile(join(dir, name), '');
      }),
    );
    const store = createStore({ dir, fs: realFs, now, warn: noop });
    await store.prune(90);
    const left = await readdir(dir);

    expect(left.toSorted()).toStrictEqual(['2020-01-01.json', '2026-05-09.jsonl', 'notes.txt']);
  });

  it('reads records line by line and skips malformed lines', async () => {
    await writeFile(
      join(dir, '2026-05-10.jsonl'),
      `${JSON.stringify(rec(1))}\nnot json\n{"type":1}\n\n${JSON.stringify(rec(2))}\n`,
    );
    await writeFile(join(dir, '2026-04-01.jsonl'), `${JSON.stringify(rec(0))}\n`);
    const seen: unknown[] = [];
    for await (const record of readRecords(dir, '2026-05-01')) {
      seen.push(record['n']);
    }

    expect(seen).toStrictEqual([1, 2]);

    for await (const _ of readRecords(join(dir, 'missing'), '0000')) {
      expect.unreachable();
    }
  });
});
