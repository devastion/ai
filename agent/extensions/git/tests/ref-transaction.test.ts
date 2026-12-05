import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

function gitEnv(source: NodeJS.ProcessEnv) {
  return {
    ...Object.fromEntries(Object.entries(source).filter(([key]) => !key.toUpperCase().startsWith('GIT_'))),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
  };
}

const env = gitEnv(process.env);
const timeout = 5000;

function git(dir: string, args: string[], input?: string, childEnv = env) {
  const result = spawnSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], {
    encoding: 'utf8',
    env: childEnv,
    input,
    timeout,
  });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function checked(dir: string, ...args: string[]) {
  const result = git(dir, args);

  if (result.status !== 0) {
    throw new Error(result.stderr);
  }

  return result.stdout.trim();
}

function waitFor(child: ChildProcessWithoutNullStreams, marker: string) {
  return new Promise<void>((resolve, reject) => {
    let output = '';
    let errors = '';
    const state: { timer?: ReturnType<typeof setTimeout> } = {};
    const handlers = {} as {
      data: (chunk: Buffer) => void;
      stderr: (chunk: Buffer) => void;
      error: (error: Error) => void;
      close: (code: number | null) => void;
    };
    function finish(error?: Error) {
      clearTimeout(state.timer);
      child.stdout.off('data', handlers.data);
      child.stderr.off('data', handlers.stderr);
      child.off('error', handlers.error);
      child.off('close', handlers.close);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }
    Object.assign(handlers, {
      data(chunk: Buffer) {
        output += chunk.toString();
        if (output.includes(marker)) {
          finish();
        }
      },
      stderr(chunk: Buffer) {
        errors += chunk.toString();
      },
      error(error: Error) {
        finish(error);
      },
      close(code: number | null) {
        finish(new Error(`Git exited ${code} before ${marker}: ${errors}`));
      },
    });
    state.timer = setTimeout(() => {
      finish(new Error(`Timed out waiting for ${marker}: ${output} ${errors}`));
    }, timeout);
    child.stdout.on('data', handlers.data);
    child.stderr.on('data', handlers.stderr);
    child.once('error', handlers.error);
    child.once('close', handlers.close);
  });
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'git-ref-transaction-'));
  try {
    checked(dir, 'init', '-q', '--ref-format=files', '-b', 'original');
    checked(dir, 'config', 'user.name', 'Test');
    checked(dir, 'config', 'user.email', 'test@example.invalid');
    checked(dir, 'commit', '--allow-empty', '-qm', 'initial');
    const old = checked(dir, 'rev-parse', 'HEAD');
    checked(dir, 'branch', 'other');
    const tree = checked(dir, 'rev-parse', 'HEAD^{tree}');
    const next = checked(dir, 'commit-tree', tree, '-p', old, '-m', 'next');
    return { dir, old, next };
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

describe('files backend HEAD update-ref transactions', () => {
  it('ignores inherited Git routing variables for synchronous and transaction processes', async () => {
    const target = fixture();
    const external = fixture();
    const hostile = gitEnv({
      ...process.env,
      GIT_DIR: join(external.dir, '.git'),
      GIT_WORK_TREE: external.dir,
      GIT_INDEX_FILE: join(external.dir, 'hostile-index'),
      GIT_OBJECT_DIRECTORY: join(external.dir, '.git', 'objects'),
      GIT_UNKNOWN_SETTING: 'inherited',
    });
    const child = spawn('git', ['-C', target.dir, 'update-ref', '--stdin'], { env: hostile, stdio: 'pipe' });
    const closed = new Promise<void>((resolve) => {
      child.once('close', () => {
        resolve();
      });
    });
    try {
      expect(
        Object.keys(hostile)
          .filter((key) => key.startsWith('GIT_'))
          .toSorted(),
      ).toStrictEqual(['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_TERMINAL_PROMPT']);

      const result = git(target.dir, ['rev-parse', '--absolute-git-dir'], undefined, hostile);

      expect(result.status).toBe(0);
      expect(realpathSync(result.stdout.trim())).toBe(realpathSync(join(target.dir, '.git')));

      const prepared = waitFor(child, 'prepare: ok\n');
      child.stdin.write(`start\nupdate HEAD ${target.next} ${target.old}\nprepare\n`);
      await prepared;
      const committed = waitFor(child, 'commit: ok\n');
      child.stdin.end('commit\n');
      await committed;

      expect(checked(target.dir, 'rev-parse', 'HEAD')).toBe(target.next);
      expect(checked(external.dir, 'rev-parse', 'HEAD')).toBe(external.old);
    } finally {
      child.kill();
      await closed;
      rmSync(target.dir, { recursive: true, force: true });
      rmSync(external.dir, { recursive: true, force: true });
    }
  });

  it('does not detect a same-OID branch switch before prepare', () => {
    const { dir, old, next } = fixture();
    try {
      checked(dir, 'switch', '-q', 'other');
      const result = git(dir, ['update-ref', '--stdin'], `start\nupdate HEAD ${next} ${old}\nprepare\ncommit\n`);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('prepare: ok');
      expect(checked(dir, 'symbolic-ref', 'HEAD')).toBe('refs/heads/other');
      expect(checked(dir, 'rev-parse', 'original')).toBe(old);
      expect(checked(dir, 'rev-parse', 'other')).toBe(next);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a stale expected OID without changing either branch', () => {
    const { dir, old, next } = fixture();
    try {
      const result = git(dir, ['update-ref', '--stdin'], `start\nupdate HEAD ${next} ${next}\nprepare\ncommit\n`);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('but expected');
      expect(checked(dir, 'symbolic-ref', 'HEAD')).toBe('refs/heads/original');
      expect(checked(dir, 'rev-parse', 'original')).toBe(old);
      expect(checked(dir, 'rev-parse', 'other')).toBe(old);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('holds HEAD and its branch locks from prepare until commit', async () => {
    const { dir, old, next } = fixture();
    const child = spawn('git', ['-C', dir, 'update-ref', '--stdin'], { env, stdio: 'pipe' });
    const closed = new Promise<void>((resolve) => {
      child.once('close', () => {
        resolve();
      });
    });
    try {
      const prepared = waitFor(child, 'prepare: ok\n');
      child.stdin.write(`start\nupdate HEAD ${next} ${old}\nprepare\n`);
      await prepared;

      const switched = git(dir, ['switch', 'other']);

      expect(switched.status).not.toBe(0);
      expect(switched.stderr).toContain("cannot lock ref 'HEAD'");

      const updated = git(dir, ['update-ref', 'refs/heads/original', next, old]);

      expect(updated.status).not.toBe(0);
      expect(updated.stderr).toContain("cannot lock ref 'refs/heads/original'");
      expect(checked(dir, 'symbolic-ref', 'HEAD')).toBe('refs/heads/original');
      expect(checked(dir, 'rev-parse', 'original')).toBe(old);
      expect(checked(dir, 'rev-parse', 'other')).toBe(old);

      const indexTree = checked(dir, 'write-tree');
      writeFileSync(join(dir, 'staged.txt'), 'concurrent staging\n');
      checked(dir, 'add', 'staged.txt');

      expect(checked(dir, 'write-tree')).not.toBe(indexTree);

      const committed = waitFor(child, 'commit: ok\n');
      child.stdin.end('commit\n');
      await committed;

      expect(checked(dir, 'symbolic-ref', 'HEAD')).toBe('refs/heads/original');
      expect(checked(dir, 'rev-parse', 'original')).toBe(next);
      expect(checked(dir, 'rev-parse', 'other')).toBe(old);
    } finally {
      child.kill();
      await closed;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
