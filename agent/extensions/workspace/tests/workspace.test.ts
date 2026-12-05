import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { argv } from 'node:process';

import { SessionManager } from '@earendil-works/pi-coding-agent';
import type { ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakePi } from './fake-pi.ts';

function sessionFile(source: SessionManager): string {
  const path = source.getSessionFile();
  if (path === undefined) {
    throw new Error('Expected a persistent session');
  }
  return path;
}

function appendUser(source: SessionManager, content: string): string {
  return source.appendMessage({ role: 'user', content, timestamp: 0 });
}

describe('/workspace', () => {
  let root: string;
  let cwd: string;
  let target: string;
  let store: string;
  let source: SessionManager;
  let paths: string[];
  let ctx: Pick<ExtensionCommandContext, 'cwd' | 'hasUI' | 'sessionManager' | 'switchSession' | 'waitForIdle'>;

  beforeEach(() => {
    const temp = realpathSync(tmpdir());
    root = mkdtempSync(join(temp, 'pi-workspace-test-'));
    vi.stubEnv('PI_CODING_AGENT_DIR', join(root, 'agent'));
    cwd = join(root, 'source');
    target = join(root, 'target with spaces');
    store = join(root, 'custom store');
    for (const dir of [cwd, target, store]) {
      mkdirSync(dir);
    }
    source = SessionManager.create(cwd, store);
    paths = [];
    ctx = {
      cwd,
      hasUI: false,
      sessionManager: source,
      waitForIdle: () => Promise.resolve(),
      switchSession: (path) => {
        paths.push(path);
        return Promise.resolve({ cancelled: false });
      },
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { force: true, recursive: true });
  });

  function openedCopy(): SessionManager {
    const [path] = paths;
    if (path === undefined) {
      throw new Error('Expected to switch to a workspace copy');
    }
    return SessionManager.open(path, store);
  }

  it.each(['selected', 'empty'])(
    'copies the full tree with %s context without changing the source',
    async (selection) => {
      const base = appendUser(source, 'base');
      const chosen = appendUser(source, 'chosen');
      source.branch(base);
      appendUser(source, 'later sibling');
      if (selection === 'selected') {
        source.branch(chosen);
      } else {
        source.resetLeaf();
      }
      const original = readFileSync(sessionFile(source), 'utf8');
      const oldLeaf = source.getLeafId();
      const { messages } = source.buildSessionContext();
      symlinkSync(target, join(cwd, 'target alias'));

      await fakePi().command('workspace', 'target alias', ctx);

      const copy = openedCopy();
      const { mode } = statSync(sessionFile(copy));

      expect(copy.getHeader()).toMatchObject({
        cwd: target,
        parentSession: sessionFile(source),
        version: source.getHeader()?.version,
      });
      expect(copy.getSessionId()).not.toBe(source.getSessionId());
      expect(dirname(sessionFile(copy))).toBe(store);
      // oxlint-disable-next-line eslint/no-bitwise -- Inspect Unix access mode without the file-type bits.
      expect(mode & 0o777).toBe(0o600);
      expect(copy.getEntries().slice(0, -1)).toStrictEqual(source.getEntries());
      expect(copy.getLeafEntry()).toMatchObject({ type: 'custom', customType: 'workspace-leaf', parentId: oldLeaf });
      expect(copy.buildSessionContext().messages).toStrictEqual(messages);
      expect(readFileSync(sessionFile(source), 'utf8')).toBe(original);
      expect(source.getLeafId()).toBe(oldLeaf);
    },
  );

  it('copies unflushed live entries and uses the configured store, not the opened file parent', async () => {
    const external = join(root, 'unflushed.jsonl');
    source.setSessionFile(external);
    const id = source.appendCustomEntry('fixture', { value: 'live only' });
    await fakePi().command('workspace', '../target with spaces', ctx);
    const copy = openedCopy();

    expect(dirname(sessionFile(copy))).toBe(store);
    expect(copy.getEntries()[0]).toStrictEqual(source.getEntry(id));
    expect(existsSync(external)).toStrictEqual(false);
  });

  it('uses the target default store when the source has default storage', async () => {
    ctx.sessionManager = SessionManager.create(cwd);
    await fakePi().command('workspace', target, ctx);

    expect(paths.map((path) => dirname(path))).toStrictEqual([SessionManager.create(target).getSessionDir()]);
  });

  it('rejects a target replaced while waiting for idle', async () => {
    ctx.waitForIdle = () => {
      renameSync(target, `${target}-old`);
      mkdirSync(target);
      return Promise.resolve();
    };

    await expect(fakePi().command('workspace', target, ctx)).rejects.toThrow('directory changed');
    expect(paths).toStrictEqual([]);
    expect(readdirSync(store)).toStrictEqual([]);
  });

  it('accepts an absolute target when the source directory has disappeared', async () => {
    rmSync(cwd, { recursive: true });
    await fakePi().command('workspace', target, ctx);

    expect(openedCopy().getCwd()).toBe(target);
  });

  it('creates a marker for a truly empty source and a unique copy each time', async () => {
    const pi = fakePi();
    await pi.command('workspace', target, ctx);
    await pi.command('workspace', target, ctx);

    expect(new Set(paths).size).toBe(2);
    expect(openedCopy().getEntries()).toStrictEqual([expect.objectContaining({ type: 'custom', parentId: null })]);
    expect(existsSync(sessionFile(source))).toStrictEqual(false);
  });

  it('rejects a collision without overwriting or removing the existing file', async () => {
    const fixed = SessionManager.create(target, store);
    const path = sessionFile(fixed);
    writeFileSync(path, 'keep');
    vi.spyOn(SessionManager, 'create').mockReturnValueOnce(fixed);

    await expect(fakePi().command('workspace', target, ctx)).rejects.toThrow('EEXIST');
    expect(readFileSync(path, 'utf8')).toBe('keep');
    expect(paths).toStrictEqual([]);
  });

  it('removes its copy on veto but not a replacement file at the same path', async () => {
    const pi = fakePi();
    writeFileSync(join(store, 'unrelated.jsonl'), 'keep');
    ctx.switchSession = (path) => {
      expect(existsSync(path)).toStrictEqual(true);

      return Promise.resolve({ cancelled: true });
    };
    await pi.command('workspace', target, ctx);

    expect(readdirSync(store)).toStrictEqual(['unrelated.jsonl']);

    ctx.switchSession = (path) => {
      unlinkSync(path);
      writeFileSync(path, 'replacement');
      paths.push(path);
      return Promise.resolve({ cancelled: true });
    };
    await pi.command('workspace', target, ctx);

    expect(readdirSync(store).toSorted()).toStrictEqual(
      [...paths.map((path) => basename(path)), 'unrelated.jsonl'].toSorted(),
    );
    expect(readFileSync(join(store, 'unrelated.jsonl'), 'utf8')).toBe('keep');

    for (const path of paths) {
      expect(readFileSync(path, 'utf8')).toBe('replacement');
    }
  });

  it('keeps the copy when switchSession throws after it could have opened it', async () => {
    const error = new Error('replacement failed');
    ctx.switchSession = (path) => {
      paths.push(path);
      return Promise.reject(error);
    };

    await expect(fakePi().command('workspace', target, ctx)).rejects.toMatchObject({ cause: error });
    expect(readdirSync(store)).toHaveLength(1);
    expect(openedCopy().getCwd()).toBe(target);
  });

  it('treats a symlink to the current directory as a no-op and rejects invalid paths or --no-session', async () => {
    const pi = fakePi();
    symlinkSync(cwd, join(cwd, 'same'));
    writeFileSync(join(cwd, 'not a directory'), '');
    await pi.command('workspace', 'same', ctx);

    await expect(pi.command('workspace', '', ctx)).rejects.toThrow('Usage:');
    await expect(pi.command('workspace', 'missing', ctx)).rejects.toThrow('ENOENT');
    await expect(pi.command('workspace', 'not a directory', ctx)).rejects.toThrow('Not a directory');

    ctx.sessionManager = SessionManager.inMemory(cwd);

    await expect(pi.command('workspace', target, ctx)).rejects.toThrow('--no-session');
    expect(paths).toStrictEqual([]);
    expect(readdirSync(store)).toStrictEqual([]);
  });

  it.each([
    { name: 'known but silent', replies: [], error: 'Cannot verify SSH status' },
    { name: 'malformed', replies: [{}], error: 'Cannot verify SSH status' },
    {
      name: 'conflicting',
      replies: [{ active: null }, { active: { path: '/remote' } }],
      error: 'Cannot verify SSH status',
    },
    { name: 'active', replies: [{ active: { path: '/remote' } }], error: 'Disconnect SSH' },
  ])('refuses $name SSH status before writing', async ({ replies, error }) => {
    const pi = fakePi([{ name: 'ssh:1' }]);
    pi.events.on('ssh/status/request/v1', () => {
      for (const reply of replies) {
        pi.events.emit('ssh/status/v1', reply);
      }
    });

    await expect(pi.command('workspace', target, ctx)).rejects.toThrow(error);
    expect(paths).toStrictEqual([]);
    expect(readdirSync(store)).toStrictEqual([]);
  });

  it('refuses a saved target even without a responder; ignores saved targets on siblings', async () => {
    const pi = fakePi();
    const local = source.appendCustomEntry('ssh:target', { target: null });
    source.appendCustomEntry('ssh:target', { target: 'fixture.invalid:/remote' });

    await expect(pi.command('workspace', target, ctx)).rejects.toThrow('saved or unknown SSH target');
    expect(readdirSync(store)).toStrictEqual([]);

    source.branch(local);
    pi.events.on('ssh/status/request/v1', () => {
      pi.events.emit('ssh/status/v1', { active: null });
    });
    await pi.command('workspace', target, ctx);

    expect(openedCopy().getLeafEntry()).toMatchObject({ parentId: local });
  });

  it.each(['--ssh', '--ssh=fixture.invalid'])(
    'refuses startup argument %s even with no SSH extension yet',
    async (arg) => {
      argv.push(arg);
      try {
        await expect(fakePi().command('workspace', target, ctx)).rejects.toThrow('Restart Pi without --ssh');
      } finally {
        argv.pop();
      }

      expect(readdirSync(store)).toStrictEqual([]);
    },
  );
});
