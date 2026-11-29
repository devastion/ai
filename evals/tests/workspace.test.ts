/* oxlint-disable no-await-in-loop, max-nested-calls -- sync git/fs setup and inspection; each bad path must be checked in turn against the same workspace */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  collectDiff,
  createWorkspace,
  initBaseCommit,
  removeWorkspace,
  truncate,
  writeAttachments,
} from '../src/workspace.ts';

describe('workspace', () => {
  it('#5 text attachments are written and committed in the base', async () => {
    const ws = await createWorkspace();
    try {
      await writeAttachments(ws, [{ path: 'src/a.ts', content: 'export const a = 1;\n', kind: 'text' }]);
      expect(readFileSync(path.join(ws, 'src/a.ts'), 'utf8')).toBe('export const a = 1;\n');
      const base = await initBaseCommit(ws);
      const tracked = execFileSync('git', ['ls-tree', '-r', '--name-only', base], {
        cwd: ws,
        encoding: 'utf8',
      });
      expect(tracked.trim()).toBe('src/a.ts');
    } finally {
      await removeWorkspace(ws);
    }
  }, 30_000);

  it('#6 escaping paths are rejected before anything is written', async () => {
    const ws = await createWorkspace();
    try {
      for (const bad of ['../evil', '/etc/x', 'a/../../evil']) {
        await expect(
          writeAttachments(ws, [
            { path: 'ok.txt', content: 'ok', kind: 'text' },
            { path: bad, content: 'x', kind: 'text' },
          ]),
        ).rejects.toThrow(/escapes the workspace/u);
      }
      expect([existsSync(path.join(ws, 'ok.txt'))]).toStrictEqual([false]);
      expect([existsSync(path.join(path.dirname(ws), 'evil'))]).toStrictEqual([false]);
    } finally {
      await removeWorkspace(ws);
    }
  }, 30_000);

  it('#7 non-text attachments are rejected with file and kind', async () => {
    const ws = await createWorkspace();
    try {
      await expect(
        writeAttachments(ws, [{ path: 'img.png', content: '', kind: 'binary-skipped', bytes: 10 }]),
      ).rejects.toThrow(/img\.png has kind "binary-skipped"/u);
    } finally {
      await removeWorkspace(ws);
    }
  }, 30_000);

  it('diff covers edits, new files and commits made by the agent', async () => {
    const ws = await createWorkspace();
    try {
      await writeAttachments(ws, [{ path: 'a.txt', content: 'one\n', kind: 'text' }]);
      const base = await initBaseCommit(ws);
      await expect(collectDiff(ws, base, 50_000)).resolves.toBe('(no changes)');
      writeFileSync(path.join(ws, 'a.txt'), 'two\n');
      writeFileSync(path.join(ws, 'b.txt'), 'new\n');
      execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'agent commit'], { cwd: ws });
      const diff = await collectDiff(ws, base, 50_000);
      expect(diff).toMatch(/2 files changed/u);
      expect(diff).toMatch(/-one\n\+two/u);
      expect(diff).toMatch(/\+\+\+ b\/b\.txt/u);
    } finally {
      await removeWorkspace(ws);
    }
  }, 30_000);

  it('#12 truncate keeps maxBytes and reports the rest', () => {
    const text = 'x'.repeat(100);
    expect(truncate(text, 100)).toBe(text);
    expect(truncate(text, 40)).toBe(`${'x'.repeat(40)}\n[diff truncated: 60 bytes omitted]`);
  });
});
