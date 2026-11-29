/* oxlint-disable unicorn/no-null, vitest/prefer-to-be-truthy, vitest/prefer-to-be-falsy, max-lines, typescript/require-await, require-await -- integration scenarios drive the extension through several steps each; booleans are asserted with toStrictEqual */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { METRICS_EVENT, SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from '@devastion/pi-lib';
import { afterEach, describe, expect, it } from 'vitest';

import { NEWER_FILES_NOTICE } from '../src/index.ts';
import type { GitResult, GitRun } from '../src/shadow.ts';
import { realGitRunner } from '../src/shadow.ts';
import { createSession, messagesOf, readProject, warnings } from './harness.ts';
import type { Session } from './harness.ts';
import { gitAvailable, write } from './workspace.ts';

const MB = 1024 * 1024;
const DAY = 86_400;
const sessions: Session[] = [];

function open(options: Parameters<typeof createSession>[0] = {}): Session {
  const session = createSession(options);
  sessions.push(session);
  return session;
}

function shadowGit(dir: string, ...args: string[]): string {
  return execFileSync('git', ['--git-dir', dir, ...args], { encoding: 'utf8' });
}

async function chainLength(s: Session, sessionId = 'session-a'): Promise<number> {
  const dir = await s.shadowDir();
  if (!existsSync(dir)) {
    return 0;
  }
  const out = shadowGit(dir, 'rev-list', '--count', `refs/pi/${sessionId}`);
  return Number(out.trim());
}

/** A turn whose first file-changing tool call runs before `effect` changes the files. */
async function turn(s: Session, effect: () => void, tool = 'write'): Promise<void> {
  await s.nextTurn();
  await s.tool(tool, tool === 'bash' ? { command: 'make' } : {});
  effect();
}

/** A turn whose tool call changes nothing. */
async function idleTurn(s: Session, tool = 'write'): Promise<void> {
  await s.nextTurn();
  await s.tool(tool, tool === 'bash' ? { command: 'make' } : {});
}

async function missingGit(): Promise<GitResult> {
  return {
    code: undefined,
    stdout: '',
    stderr: 'spawn git ENOENT',
    timedOut: false,
    spawnError: 'ENOENT',
  };
}

async function hangingGit(): Promise<GitResult> {
  return { code: undefined, stdout: '', stderr: '', timedOut: true };
}

async function brokenWriteTree(run: GitRun): Promise<GitResult> {
  if (run.args.includes('write-tree')) {
    return { code: 128, stdout: '', stderr: 'fatal: broken', timedOut: false };
  }
  return realGitRunner(run);
}

async function prepared(options: Parameters<typeof createSession>[0] = {}): Promise<Session> {
  const s = open(options);
  const { project } = s.workspace;
  write(project, 'a.ts', 'a1');
  write(project, 'b.ts', 'b1');
  await s.start();
  await turn(s, () => {
    write(project, 'a.ts', 'a2');
    rmSync(join(project, 'b.ts'));
    write(project, 'c.ts', 'c1');
  });
  return s;
}

async function withPrompt(options: Parameters<typeof createSession>[0] = {}): Promise<Session> {
  const s = open(options);
  write(s.workspace.project, 'a.ts', 'a1\n');
  write(s.workspace.project, 'big.bin', Buffer.alloc(8 * MB));
  await s.start();
  await s.pi.emit('before_agent_start', { type: 'before_agent_start', prompt: 'fix it' }, s.ctx);
  await turn(s, () => {
    write(s.workspace.project, 'a.ts', 'a2\n');
  });
  return s;
}

function status(s: Session): string | undefined {
  return s.ui.statuses.get('checkpoint');
}

describe.runIf(gitAvailable())('checkpoint extension', () => {
  afterEach(() => {
    for (const session of sessions.splice(0)) {
      session.workspace.cleanup();
    }
  });

  describe('snapshots', () => {
    it('takes none for a turn that only reads', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await s.nextTurn();
      await s.tool('read');
      await s.tool('grep');
      await s.tool('bash', { command: 'ls -la && git status' });
      expect(s.pi.entries).toHaveLength(0);
      expect(existsSync(await s.shadowDir())).toBe(false);
      expect(status(s)).toBeUndefined();
    });

    it('takes one for three parallel edits in a turn', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await s.nextTurn();
      await Promise.all([s.tool('write'), s.tool('edit'), s.tool('edit')]);
      await s.tool('bash', { command: 'make' });
      expect(s.pi.entries).toHaveLength(1);
      expect(s.pi.entries[0]).toMatchObject({
        type: 'checkpoint:created',
        data: { turn: 0, filesChanged: 1, prompt: '' },
      });
      await expect(chainLength(s)).resolves.toBe(1);
      expect(status(s)).toBe('⎌ 1');
    });

    it('reuses the commit for a turn that changed nothing', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await idleTurn(s);
      await idleTurn(s, 'bash');
      expect(s.pi.entries).toHaveLength(1);
      await expect(chainLength(s)).resolves.toBe(1);
    });

    it('counts three snapshots in the status', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'v1');
      await s.start();
      await turn(s, () => {
        write(s.workspace.project, 'a.ts', 'v2');
      });
      await turn(
        s,
        () => {
          write(s.workspace.project, 'a.ts', 'v3');
        },
        'edit',
      );
      await turn(s, () => {
        write(s.workspace.project, 'a.ts', 'v4');
      });
      expect(status(s)).toBe('⎌ 3');
      expect(s.pi.entries).toHaveLength(3);
    });

    it('records the prompt of the run and files left out for their size', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'one');
      write(s.workspace.project, 'big.bin', Buffer.alloc(8 * MB));
      await s.start();
      await s.pi.emit('before_agent_start', { type: 'before_agent_start', prompt: 'fix the parser' }, s.ctx);
      await idleTurn(s);
      expect(s.pi.entries[0]?.data).toMatchObject({ prompt: 'fix the parser', skipped: ['big.bin'] });
    });

    it('does nothing when disabled', async () => {
      const s = open({ config: { enabled: false } });
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await idleTurn(s);
      expect(s.pi.entries).toHaveLength(0);
      expect(status(s)).toBeUndefined();
    });

    it('warns once about a bad config key and keeps working', async () => {
      const s = open({ config: { maxFiles: 'many' } });
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await idleTurn(s);
      expect(warnings(s.ui)).toHaveLength(1);
      expect(s.pi.entries).toHaveLength(1);
    });

    it('trims the chain to keepPerSession and keeps the log entries valid by tree', async () => {
      const s = open({ config: { keepPerSession: 2 } });
      write(s.workspace.project, 'a.ts', 'v1');
      await s.start();
      await turn(s, () => {
        write(s.workspace.project, 'a.ts', 'v2');
      });
      await turn(s, () => {
        write(s.workspace.project, 'a.ts', 'v3');
      });
      await turn(s, () => {
        write(s.workspace.project, 'a.ts', 'v4');
      });
      await s.ext.settled();
      await expect(chainLength(s)).resolves.toBe(2);
      const dir = await s.shadowDir();
      const trees = shadowGit(dir, 'log', '--format=%T', 'refs/pi/session-a').trim().split('\n');
      const logged = s.pi.entries.map((entry) => (entry.data as { tree: string }).tree);
      expect(trees).toStrictEqual(logged.slice(1).toReversed());
    });

    it('continues a fork from its parent session', async () => {
      const parent = open({ context: { sessionId: 'parent-id' } });
      write(parent.workspace.project, 'a.ts', 'v1');
      await parent.start();
      await turn(parent, () => {
        write(parent.workspace.project, 'a.ts', 'v2');
      });
      const child = open({
        workspace: parent.workspace,
        context: { sessionId: 'child-id', parentSession: '/sessions/2025-01-01T00-00-00_parent-id.jsonl' },
      });
      await child.start();
      await turn(child, () => {
        write(child.workspace.project, 'a.ts', 'v3');
      });
      await expect(chainLength(child, 'child-id')).resolves.toBe(2);
      await expect(chainLength(child, 'parent-id')).resolves.toBe(1);
    });
  });

  describe('failures', () => {
    it('warns once and disables the session when git is missing', async () => {
      const s = open({ run: missingGit });
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await idleTurn(s);
      await idleTurn(s, 'edit');
      expect(warnings(s.ui)).toStrictEqual(['checkpoint: git not found; checkpoints are off for this session']);
      expect(s.pi.entries).toHaveLength(0);
    });

    it('warns once when git times out and lets the tool run', async () => {
      const s = open({ run: hangingGit, config: { gitTimeoutMs: 50 } });
      write(s.workspace.project, 'a.ts', 'one');
      await s.start();
      await idleTurn(s);
      await idleTurn(s);
      const found = warnings(s.ui);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(
        /^checkpoint: snapshot failed \(.*timed out after 50 ms\); \/undo won't cover this turn$/u,
      );
    });

    it('warns once when a project has more files than maxFiles', async () => {
      const s = open({ config: { maxFiles: 1 } });
      write(s.workspace.project, 'a.ts', '1');
      write(s.workspace.project, 'b.ts', '2');
      await s.start();
      await idleTurn(s);
      await idleTurn(s);
      expect(warnings(s.ui)).toHaveLength(1);
      expect(warnings(s.ui)[0]).toContain('exceed maxFiles');
      expect(s.pi.entries).toHaveLength(0);
    });

    it('skips the snapshot when git fails for a real reason', async () => {
      const s = open({ run: brokenWriteTree });
      write(s.workspace.project, 'a.ts', '1');
      await s.start();
      await idleTurn(s);
      expect(warnings(s.ui)[0]).toContain('fatal: broken');
    });
  });

  describe('/undo', () => {
    it('restores a.ts, b.ts and c.ts, and a second /undo toggles back', async () => {
      const s = await prepared();
      const { project } = s.workspace;
      await s.command('undo');
      expect(s.ui.confirms).toStrictEqual([
        {
          title: 'Restore checkpoint 1?',
          message:
            '1 modified, 1 restored, 1 deleted. Your git repo, branches and index are not touched. /undo reverts this.',
        },
      ]);
      expect(messagesOf(s.ui)).toContain('Restored checkpoint 1 (1 modified, 1 restored, 1 deleted). /undo to revert.');
      expect([readProject(project, 'a.ts'), readProject(project, 'b.ts'), readProject(project, 'c.ts')]).toStrictEqual([
        'a1',
        'b1',
        undefined,
      ]);
      expect(status(s)).toBe('⎌ 1');

      await s.command('undo');
      expect(s.ui.confirms.at(-1)?.title).toBe('Restore checkpoint 2?');
      expect([readProject(project, 'a.ts'), readProject(project, 'b.ts'), readProject(project, 'c.ts')]).toStrictEqual([
        'a2',
        undefined,
        'c1',
      ]);
      await expect(chainLength(s)).resolves.toBe(3);
    });

    it('leaves ignored files alone', async () => {
      const s = open();
      const { project } = s.workspace;
      write(project, '.gitignore', 'out.log\n');
      write(project, 'a.ts', 'a1');
      write(project, 'out.log', 'log1');
      await s.start();
      await turn(s, () => {
        write(project, 'a.ts', 'a2');
        write(project, 'out.log', 'log2');
      });
      await s.command('undo');
      expect(readProject(project, 'a.ts')).toBe('a1');
      expect(readProject(project, 'out.log')).toBe('log2');
    });

    it('leaves no pre-restore snapshot after confirm No', async () => {
      const s = await prepared();
      s.ui.confirmAnswer = false;
      await s.command('undo');
      expect(readProject(s.workspace.project, 'a.ts')).toBe('a2');
      await expect(chainLength(s)).resolves.toBe(1);
      expect(messagesOf(s.ui).some((message) => message.startsWith('Restored'))).toBe(false);
    });

    it.each([
      ['the agent is running', { idle: false }],
      ['there is no UI', { hasUI: false }],
    ])('refuses when %s', async (_name, context) => {
      const s = await prepared({ context });
      await s.command('undo');
      await s.command('checkpoint', 'restore 1');
      expect(s.ui.confirms).toHaveLength(0);
      expect(
        messagesOf(s.ui).filter((m) => m === 'Restore only works while the agent is idle, with a UI.'),
      ).toHaveLength(2);
      expect(readProject(s.workspace.project, 'a.ts')).toBe('a2');
      await expect(chainLength(s)).resolves.toBe(1);
    });

    it('says so when there is nothing to undo', async () => {
      const s = open();
      write(s.workspace.project, 'a.ts', 'a1');
      await s.start();
      await s.command('undo');
      expect(messagesOf(s.ui)).toContain('No checkpoints to restore.');
      await idleTurn(s);
      await s.command('undo');
      expect(messagesOf(s.ui)).toContain('Nothing to undo: the files match the newest checkpoint.');
    });
  });

  describe('/checkpoint', () => {
    it('lists newest first in the TUI with the disk usage in the header', async () => {
      const s = await withPrompt();
      s.ui.selectAnswer = undefined;
      await s.command('checkpoint');
      const [select] = s.ui.selects;
      expect(select?.title).toMatch(/^Checkpoints: 1 · [\d.]+ (?:B|KB|MB|GB) on disk$/u);
      expect(select?.options).toHaveLength(1);
      expect(select?.options[0]).toMatch(/^\[1\] \d\d:\d\d turn 0 · fix it · 1 files$/u);
      expect(s.ui.confirms).toHaveLength(0);
    });

    it('restores the entry chosen from the list', async () => {
      const s = await withPrompt();
      await s.command('checkpoint', 'list');
      expect(s.ui.confirms[0]?.title).toBe('Restore checkpoint 1?');
      expect(readProject(s.workspace.project, 'a.ts')).toBe('a1\n');
    });

    it('posts the list without a TUI', async () => {
      const s = await withPrompt({ context: { mode: 'print', hasUI: false } });
      await s.command('checkpoint', 'list');
      expect(s.pi.messages).toHaveLength(1);
      expect(s.pi.messages[0]?.customType).toBe('checkpoint:list');
      expect(s.pi.messages[0]?.content).toMatch(/\[1\] \d\d:\d\d turn 0 · fix it · 1 files/u);
    });

    it('shows a diff stat and the files skipped for size', async () => {
      const s = await withPrompt();
      await s.command('checkpoint', 'diff 1');
      expect(s.pi.messages[0]?.customType).toBe('checkpoint:diff');
      expect(s.pi.messages[0]?.content).toContain('a.ts');
      expect(s.pi.messages[0]?.content).toContain('big.bin  skipped (size)');
    });

    it('restores a numbered checkpoint', async () => {
      const s = await withPrompt();
      await s.command('checkpoint', 'restore 1');
      expect(readProject(s.workspace.project, 'a.ts')).toBe('a1\n');
      expect(messagesOf(s.ui).some((m) => m.startsWith('Restored checkpoint 1 ('))).toBe(true);
    });

    it('saves a manual checkpoint, once per state', async () => {
      const s = await withPrompt();
      write(s.workspace.project, 'a.ts', 'a3\n');
      await s.command('checkpoint', 'save');
      expect(status(s)).toBe('⎌ 2');
      await s.command('checkpoint', 'save');
      expect(status(s)).toBe('⎌ 2');
      expect(messagesOf(s.ui)).toContain('Nothing changed since the last checkpoint.');
      const dir = await s.shadowDir();
      expect(shadowGit(dir, 'log', '-1', '--format=%s', 'refs/pi/session-a')).toContain('"reason":"manual"');
    });

    it('reports an unknown number and unknown subcommands', async () => {
      const s = await withPrompt();
      await s.command('checkpoint', 'restore 9');
      await s.command('checkpoint', 'bogus');
      expect(warnings(s.ui)).toHaveLength(2);
    });

    it('says there is nothing yet', async () => {
      const s = open();
      await s.start();
      await s.command('checkpoint');
      expect(messagesOf(s.ui)).toContain('No checkpoints yet.');
    });
  });

  describe('sessions', () => {
    it('keeps two sessions of one project apart when they snapshot at once', async () => {
      const one = open({ context: { sessionId: 's1' } });
      const two = open({ workspace: one.workspace, context: { sessionId: 's2' } });
      write(one.workspace.project, 'a.ts', 'a1');
      await Promise.all([one.start(), two.start()]);
      await Promise.all([one.nextTurn(), two.nextTurn()]);
      await Promise.all([one.tool('write'), two.tool('write')]);
      expect(warnings(one.ui)).toStrictEqual([]);
      expect(warnings(two.ui)).toStrictEqual([]);
      expect(status(one)).toBe('⎌ 1');
      expect(status(two)).toBe('⎌ 1');
      const dir = await one.shadowDir();
      const refs = shadowGit(dir, 'for-each-ref', '--format=%(refname)', 'refs/pi/').trim().split('\n');
      expect(refs.toSorted()).toStrictEqual(['refs/pi/s1', 'refs/pi/s2']);
      expect(existsSync(join(dir, 'index-s1'))).toBe(true);
      expect(existsSync(join(dir, 'index-s2'))).toBe(true);
    });

    it('tells the user when a navigated-to point has other files, and never restores by itself', async () => {
      const s = open();
      const { project } = s.workspace;
      write(project, 'a.ts', 'a1');
      await s.start();
      await turn(s, () => {
        write(project, 'a.ts', 'a2');
      });
      await s.pi.emit('session_tree', { type: 'session_tree', newLeafId: 'x', oldLeafId: 'y' }, s.ctx);
      expect(messagesOf(s.ui)).toContain(NEWER_FILES_NOTICE);
      expect(readProject(project, 'a.ts')).toBe('a2');
    });

    it('stays quiet when the files match the point, or the branch has no checkpoint', async () => {
      const s = open();
      const { project } = s.workspace;
      write(project, 'a.ts', 'a1');
      await s.start();
      await idleTurn(s);
      await s.pi.emit('session_tree', { type: 'session_tree', newLeafId: 'x', oldLeafId: 'y' }, s.ctx);
      const empty = open({ context: { branch: [] }, workspace: s.workspace });
      await empty.start();
      await empty.pi.emit('session_tree', { type: 'session_tree', newLeafId: 'x', oldLeafId: 'y' }, empty.ctx);
      expect(messagesOf(s.ui)).not.toContain(NEWER_FILES_NOTICE);
      expect(messagesOf(empty.ui)).not.toContain(NEWER_FILES_NOTICE);
    });

    it('deletes refs older than maxAgeDays at start and runs gc once a day', async () => {
      const first = open({ context: { sessionId: 'old-session' } });
      write(first.workspace.project, 'a.ts', 'a1');
      await first.start();
      await idleTurn(first);
      const dir = await first.shadowDir();
      const old = new Date(Date.now() - 15 * DAY * 1000).toISOString();
      const tree = shadowGit(dir, 'rev-parse', 'refs/pi/old-session^{tree}').trim();
      const commit = execFileSync('git', ['--git-dir', dir, 'commit-tree', tree, '-m', 'old'], {
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: old,
          GIT_COMMITTER_DATE: old,
          GIT_AUTHOR_NAME: 'p',
          GIT_AUTHOR_EMAIL: 'p@p',
          GIT_COMMITTER_NAME: 'p',
          GIT_COMMITTER_EMAIL: 'p@p',
        },
      }).trim();
      shadowGit(dir, 'update-ref', 'refs/pi/stale', commit);
      writeFileSync(join(dir, 'index-stale'), 'x');
      const second = open({ workspace: first.workspace, context: { sessionId: 'new-session' } });
      await second.start();
      const refs = shadowGit(dir, 'for-each-ref', '--format=%(refname)', 'refs/pi/').trim().split('\n');
      expect(refs).toStrictEqual(['refs/pi/old-session']);
      expect(existsSync(join(dir, 'index-stale'))).toBe(false);
      expect(existsSync(join(dir, 'pi-last-gc'))).toBe(true);
      const marker = readFileSync(join(dir, 'pi-last-gc'), 'utf8');
      const third = open({ workspace: first.workspace, context: { sessionId: 'third' } });
      await third.start();
      expect(readFileSync(join(dir, 'pi-last-gc'), 'utf8')).toBe(marker);
    });
  });

  describe('ssh', () => {
    it('asks the ssh extension for its status at session start', async () => {
      const s = open();
      const requests: unknown[] = [];
      s.pi.api.events.on(SSH_STATUS_REQUEST_EVENT, (payload) => {
        requests.push(payload);
      });
      await s.start();
      expect(requests).toHaveLength(1);
    });

    it('takes no snapshots, shows ⎌ off (ssh) and refuses to restore while connected', async () => {
      const s = open();
      const { project } = s.workspace;
      write(project, 'a.ts', 'a1');
      await s.start();
      await turn(s, () => {
        write(project, 'a.ts', 'a2');
      });
      expect(status(s)).toBe('⎌ 1');

      s.pi.publish(SSH_STATUS_EVENT, { active: { host: 'devbox', path: '/srv', os: 'Linux', since: 1 } });
      expect(status(s)).toBe('⎌ off (ssh)');
      await turn(s, () => {
        write(project, 'a.ts', 'a3');
      });
      expect(s.pi.entries).toHaveLength(1);
      await s.command('undo');
      await s.command('checkpoint', 'restore 1');
      expect(messagesOf(s.ui).filter((m) => m === 'Checkpoints are local only; disconnect SSH first.')).toHaveLength(2);
      expect(readProject(project, 'a.ts')).toBe('a3');

      s.pi.publish(SSH_STATUS_EVENT, { active: null });
      expect(status(s)).toBe('⎌ 1');
      await turn(s, () => {
        write(project, 'a.ts', 'a4');
      });
      expect(s.pi.entries).toHaveLength(2);
    });
  });
});

describe('checkpoint metrics event', () => {
  it('emits snapshot and restore with a file count only', async () => {
    const s = open();
    const { project } = s.workspace;
    write(project, 'a.ts', 'a1');
    const seen: unknown[] = [];
    s.pi.api.events.on(METRICS_EVENT, (data) => {
      seen.push(data);
    });
    await s.start();
    await turn(s, () => {
      write(project, 'a.ts', 'a2');
    });
    await s.command('undo');
    expect(seen).toStrictEqual([
      { ext: 'checkpoint', name: 'snapshot', data: { files: 1 } },
      { ext: 'checkpoint', name: 'restore', data: { files: 1 } },
    ]);
  });
});
