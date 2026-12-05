import { existsSync, mkdirSync, mkdtempSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  captureFileName,
  createPreviewCache,
  directorySize,
  pruneSessions,
  readPreview,
  realFs,
  sessionDirName,
  writeFiles,
} from '../src/store.ts';

const DAY = 86_400_000;

function tmp(): string {
  return mkdtempSync(join(tmpdir(), 'debug-provider-store-'));
}

function age(path: string, days: number): void {
  const when = new Date(Date.now() - days * DAY);
  utimesSync(path, when, when);
}

describe('names', () => {
  it('sanitises session ids and file names', () => {
    expect(sessionDirName('a/b c')).toBe('a_b_c');
    expect(sessionDirName('../x')).toBe('_.._x');
    expect(captureFileName(3, 'open/ai', 'gpt 5')).toBe('3-open_ai-gpt_5.jsonl');
  });
});

describe('writeFiles', () => {
  it('creates the directory with mode 0700 and files with mode 0600', async () => {
    const root = join(tmp(), 'debug-provider', 'sess');
    const file = join(root, '1-a.jsonl');
    await writeFiles(realFs, root, [{ path: file, content: 'x\n' }]);

    // oxlint-disable-next-line no-bitwise -- file mode bits
    expect(statSync(root).mode & 0o777).toBe(0o700);
    // oxlint-disable-next-line no-bitwise -- file mode bits
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe('pruneSessions', () => {
  it('deletes old session dirs only, leaving symlinks, files, other names and the current session', async () => {
    const root = tmp();
    const old = join(root, 'old-session');
    const fresh = join(root, 'fresh');
    const current = join(root, 'current');
    const odd = join(root, 'has space');
    const target = join(tmp(), 'target');
    for (const dir of [old, fresh, current, odd, target]) {
      mkdirSync(dir);
      writeFileSync(join(dir, 'f'), 'x');
    }
    symlinkSync(target, join(root, 'link'));
    writeFileSync(join(root, 'notes.txt'), 'x');
    age(old, 4);
    age(current, 10);
    age(odd, 10);
    age(target, 10);
    age(join(root, 'notes.txt'), 10);
    await pruneSessions(realFs, { root, currentSessionId: 'current', retentionDays: 3, nowMs: Date.now() });

    expect([existsSync(old)]).toStrictEqual([false]);
    expect(
      [fresh, current, odd, target, join(root, 'link'), join(root, 'notes.txt')].map((path) => existsSync(path)),
    ).toStrictEqual([true, true, true, true, true, true]);
  });

  it('does nothing when the directory does not exist', async () => {
    const root = join(tmp(), 'none');
    const options = { root, currentSessionId: 's', retentionDays: 3, nowMs: Date.now() };

    await expect(pruneSessions(realFs, options)).resolves.toBeUndefined();
  });
});

describe('directorySize', () => {
  it('sums file sizes in session directories', async () => {
    const root = tmp();
    mkdirSync(join(root, 's'));
    writeFileSync(join(root, 's', 'a'), '12345');

    await expect(directorySize(realFs, root)).resolves.toBe(5);
  });
});

function capture(events: number, footer = true): string {
  const lines = ['{"provider":"p"}'];
  for (let i = 0; i < events; i += 1) {
    lines.push(JSON.stringify({ ms: i, data: { i } }));
  }
  if (footer) {
    lines.push('{"summary":{}}');
  }
  return `${lines.join('\n')}\n`;
}

describe('readPreview', () => {
  it('skips the header and the footer', () => {
    const path = join(tmp(), 'c.jsonl');
    writeFileSync(path, capture(2));

    expect(readPreview(path)).toStrictEqual([
      { ms: 0, data: { i: 0 } },
      { ms: 1, data: { i: 1 } },
    ]);
  });

  it('returns at most 50 events', () => {
    const path = join(tmp(), 'c.jsonl');
    writeFileSync(path, capture(500));

    expect(readPreview(path)).toHaveLength(50);
  });

  it('is undefined for a missing file and cached per path', () => {
    const path = join(tmp(), 'c.jsonl');
    const preview = createPreviewCache();

    expect(preview(path)).toBeUndefined();

    writeFileSync(path, capture(1));

    expect(preview(path)).toBeUndefined();
  });
});
