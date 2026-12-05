/* oxlint-disable max-lines, unicorn/no-useless-undefined, typescript/require-await, require-await, typescript/strict-void-return -- integration scenarios drive a fake pi through several steps each; fake responders branch on the script; the payloads under test use null */
import { describe, expect, it } from 'vitest';

import { parseConfig } from '../src/config.ts';
import { createSshExtension } from '../src/index.ts';
import { createContext, createFakePi, createFakeUi, savedEntry } from './fake-pi.ts';
import type { FakeContext, FakePi, FakeUi } from './fake-pi.ts';
import { createFakeSpawn, PROBE_OK, tick } from './fake-ssh.ts';
import type { Call, Reply } from './fake-ssh.ts';

type Setup = {
  pi: FakePi;
  ui: FakeUi;
  ctx: FakeContext;
  calls: Call[];
  setReply: (reply: (call: Call) => Reply) => void;
};

function defaultReply(call: Call): Reply {
  if (call.script.includes('pi-ssh-cwd')) {
    return { stdout: PROBE_OK };
  }
  if (call.script.startsWith('cat -- ')) {
    return { stdout: 'remote file\n' };
  }
  return {};
}

function setup(options: { hasUI?: boolean; branch?: unknown[]; config?: unknown } = {}): Setup {
  const responder = { reply: defaultReply };
  const { spawn, calls } = createFakeSpawn((call) => responder.reply(call));
  const pi = createFakePi();
  createSshExtension({
    spawn,
    controlDir: () => '/tmp/pi-ssh-test',
    loadConfig: async () => parseConfig(options.config ?? {}, 'ssh.json'),
    readHosts: async () => ['devbox', 'dev2', 'gh'],
  })(pi.api);
  const ui = createFakeUi();
  const ctx = createContext(ui, { hasUI: options.hasUI ?? true, branch: options.branch ?? [] });
  return {
    pi,
    ui,
    ctx,
    calls,
    setReply: (next) => {
      responder.reply = next;
    },
  };
}

async function start(s: Setup, reason = 'startup'): Promise<void> {
  await s.pi.emit('session_start', { type: 'session_start', reason }, s.ctx);
}

function lastStatus(pi: FakePi): unknown {
  return pi.published.at(-1);
}

async function connected(): Promise<Setup> {
  const s = setup();
  await start(s);
  await s.pi.command('ssh', 'connect me@devbox:/srv/app', s.ctx);
  return s;
}

describe('startup and connect', () => {
  it('blocks interactive user commands before routing to remote operations', async () => {
    const s = await connected();
    const result = await s.pi.emit('user_bash', { command: 'i echo hello', cwd: '/Users/me/proj' }, s.ctx);

    expect(result).toMatchObject({
      result: { exitCode: 1, output: 'Interactive commands are unavailable while SSH is connected. Disconnect first.' },
    });
    await expect(
      s.pi.emit('user_bash', { command: 'echo hello', cwd: '/Users/me/proj' }, s.ctx),
    ).resolves.toHaveProperty('operations');
  });

  it('stays local and publishes active: null at startup without a flag', async () => {
    const s = setup();
    await start(s);

    expect(lastStatus(s.pi)).toStrictEqual({ active: null });
    expect(s.calls).toHaveLength(0);
  });

  it('17: connect switches tools, sets the status and publishes active', async () => {
    const s = await connected();

    expect(s.pi.activeTools).toStrictEqual(['read', 'bash', 'edit', 'write', 'find', 'ls', 'other']);
    expect(s.ui.statuses.get('ssh')).toBe('⇄ me@devbox:/srv/app');
    expect(lastStatus(s.pi)).toMatchObject({
      active: { host: 'me@devbox', path: '/srv/app', os: 'Linux' },
    });
    expect(s.pi.entries).toContainEqual({ type: 'ssh:target', data: { target: 'me@devbox:/srv/app' } });
  });

  it('18: a failed probe stays local, notifies stderr and leaves the tools alone', async () => {
    const s = setup();
    s.setReply(() => ({ code: 255, stderr: 'Permission denied (publickey).' }));
    await start(s);
    const before = [...s.pi.activeTools];
    await s.pi.command('ssh', 'connect devbox', s.ctx);

    expect(s.pi.activeTools).toStrictEqual(before);
    expect(s.ui.notifications.at(-1)).toMatchObject({ type: 'error' });
    expect(s.ui.notifications.at(-1)?.message).toContain('Permission denied');
    expect(lastStatus(s.pi)).toStrictEqual({ active: null });
    expect(s.ui.statuses.get('ssh')).toBeUndefined();
  });

  it('refuses an unsupported OS and a remote without mv', async () => {
    const s = setup();
    await start(s);
    s.setReply(() => ({ stdout: 'pi-ssh-cwd:/c\npi-ssh-os:MINGW64_NT\n' }));
    await s.pi.command('ssh', 'connect win', s.ctx);

    expect(s.ui.notifications.at(-1)?.message).toBe('ssh: unsupported remote OS MINGW64_NT');

    s.setReply(() => ({
      stdout: 'pi-ssh-cwd:/c\npi-ssh-os:Linux\npi-ssh-tool:cat\npi-ssh-tool:test\npi-ssh-tool:mkdir\n',
    }));
    await s.pi.command('ssh', 'connect bare', s.ctx);

    expect(s.ui.notifications.at(-1)?.message).toContain('mv');
    expect(s.pi.activeTools).toContain('grep');
  });

  it('rejects a target that ssh would read as an option without spawning', async () => {
    const s = setup();
    await start(s);
    await s.pi.command('ssh', 'connect -oProxyCommand=x', s.ctx);

    expect(s.calls).toHaveLength(0);
    expect(s.ui.notifications.at(-1)?.type).toBe('error');
  });

  it('reconnecting while connected disconnects first', async () => {
    const s = await connected();
    await s.pi.command('ssh', 'connect other:/x', s.ctx);
    const exits = s.calls.filter((call) => call.args[0] === '-O');

    expect(exits).toHaveLength(1);
    expect(s.pi.published.map((p) => (p as { active: unknown }).active === null)).toStrictEqual([
      true,
      false,
      true,
      false,
    ]);
  });
});

describe('disconnect', () => {
  it('19: restores the tools, closes the master, publishes null and clears the status', async () => {
    const s = await connected();
    await s.pi.command('ssh', 'disconnect', s.ctx);

    expect(s.pi.activeTools).toStrictEqual([
      'read',
      'bash',
      'edit',
      'write',
      'grep',
      'find',
      'ls',
      'powershell',
      'other',
    ]);
    expect(s.calls.some((call) => call.args[0] === '-O' && call.args[1] === 'exit')).toBe(true);
    expect(lastStatus(s.pi)).toStrictEqual({ active: null });
    expect(s.ui.statuses.get('ssh')).toBeUndefined();
    expect(s.pi.entries.at(-1)).toStrictEqual({ type: 'ssh:target', data: { target: null } });
  });

  it('session_shutdown disconnects without recording a disconnect entry', async () => {
    const s = await connected();
    const entries = s.pi.entries.length;
    await s.pi.emit('session_shutdown', { type: 'session_shutdown' }, s.ctx);

    expect(s.pi.activeTools).toContain('grep');
    expect(s.pi.entries).toHaveLength(entries);
    expect(lastStatus(s.pi)).toStrictEqual({ active: null });
  });
});

describe('status events', () => {
  it('24: re-emits the current status on request', async () => {
    const s = await connected();
    const before = s.pi.published.length;
    s.pi.api.events.emit('ssh/status/request/v1', undefined);

    expect(s.pi.published).toHaveLength(before + 1);
    expect(lastStatus(s.pi)).toMatchObject({ active: { host: 'me@devbox' } });
  });
});

describe('/ssh', () => {
  it('reports the state, the missing optional tools and completes', async () => {
    const s = await connected();
    s.setReply((call) =>
      call.script.includes('pi-ssh-cwd')
        ? {
            stdout:
              'pi-ssh-cwd:/srv/app\npi-ssh-os:Linux\npi-ssh-tool:cat\npi-ssh-tool:test\npi-ssh-tool:mkdir\npi-ssh-tool:mv\n',
          }
        : {},
    );
    await s.pi.command('ssh', 'connect devbox', s.ctx);
    await s.pi.command('ssh', '', s.ctx);
    const message = s.ui.notifications.at(-1)?.message ?? '';

    expect(message).toContain('connected to devbox');
    expect(message).toContain('missing optional tools: rg, file');
    await expect(s.pi.completions('ssh', 'connect de')).resolves.toStrictEqual(
      [
        { value: 'connect devbox', label: 'devbox' },
        { value: 'connect dev2', label: 'dev2' },
      ].filter((item) => item.label.startsWith('de')),
    );
    await expect(s.pi.completions('ssh', 'dis')).resolves.toStrictEqual([{ value: 'disconnect', label: 'disconnect' }]);
  });
});

describe('persistence', () => {
  it('25: resume with a saved target and UI reconnects when the user says yes', async () => {
    const s = setup({ branch: [savedEntry('me@devbox:/srv/app')] });
    await start(s, 'resume');

    expect(s.ui.confirms).toStrictEqual([{ title: 'Reconnect over SSH?', message: 'me@devbox:/srv/app' }]);
    expect(s.pi.activeTools).not.toContain('grep');
  });

  it('stays local when the user says no', async () => {
    const s = setup({ branch: [savedEntry('devbox')] });
    s.ui.confirmAnswer = false;
    await start(s, 'fork');

    expect(s.pi.activeTools).toContain('grep');
    expect(lastStatus(s.pi)).toStrictEqual({ active: null });
  });

  it('26: resume with a saved target and no UI stays local and leaves one line', async () => {
    const s = setup({ hasUI: false, branch: [savedEntry('devbox')] });
    await start(s, 'resume');

    expect(s.calls).toHaveLength(0);
    expect(s.pi.entries).toStrictEqual([
      { type: 'ssh:skipped', data: { target: 'devbox', reason: 'no UI to confirm the reconnect; staying local' } },
    ]);
  });

  it('does not offer a target the session already disconnected from', async () => {
    const s = setup({ branch: [savedEntry('devbox'), savedEntry(null)] });
    await start(s, 'resume');

    expect(s.ui.confirms).toHaveLength(0);
  });

  it('27: the --ssh flag wins over a different saved target, without a prompt', async () => {
    const s = setup({ branch: [savedEntry('old-host')] });
    s.pi.flags.set('ssh', 'new-host:/w');
    await start(s, 'resume');

    expect(s.ui.confirms).toHaveLength(0);
    expect(s.calls[0]?.args).toContain('new-host');
    expect(s.calls.some((call) => call.args.includes('old-host'))).toBe(false);
  });

  it('does not reconnect on a plain startup', async () => {
    const s = setup({ branch: [savedEntry('devbox')] });
    await start(s, 'startup');

    expect(s.ui.confirms).toHaveLength(0);
  });
});

describe('configuration', () => {
  it('28: rejects an extraSshArgs entry that disables host-key checks and warns', async () => {
    const s = setup({ config: { extraSshArgs: ['-o', 'StrictHostKeyChecking=no', '-J', 'bastion'] } });
    await start(s);

    expect(s.ui.notifications[0]).toMatchObject({ type: 'warning' });
    expect(s.ui.notifications[0]?.message).toContain('StrictHostKeyChecking=no');

    await s.pi.command('ssh', 'connect devbox', s.ctx);
    const args = s.calls[0]?.args ?? [];

    expect(args.join(' ')).not.toContain('StrictHostKeyChecking');
    expect(args).toContain('bastion');
  });
});

describe('prompt and user commands', () => {
  it('rewrites the system prompt only while remote', async () => {
    const s = setup();
    await start(s);
    const event = { systemPrompt: '<cwd>\n/Users/me/proj\n</cwd>' };

    await expect(s.pi.emit('before_agent_start', event, s.ctx)).resolves.toBeUndefined();

    await s.pi.command('ssh', 'connect me@devbox:/srv/app', s.ctx);
    const result = (await s.pi.emit('before_agent_start', event, s.ctx)) as { systemPrompt: string };

    expect(result.systemPrompt).toContain('Current working directory: /srv/app on me@devbox (via SSH)');
    expect(result.systemPrompt).toContain('You are connected to me@devbox over SSH.');
  });

  it('runs ! commands on the remote while connected, locally otherwise', async () => {
    const s = setup();
    await start(s);

    await expect(s.pi.emit('user_bash', { command: 'pwd', cwd: '/Users/me/proj' }, s.ctx)).resolves.toBeUndefined();

    await s.pi.command('ssh', 'connect me@devbox:/srv/app', s.ctx);
    const result = (await s.pi.emit('user_bash', { command: 'pwd', cwd: '/Users/me/proj' }, s.ctx)) as {
      operations: {
        exec: (c: string, cwd: string, o: { onData: (d: Buffer) => void }) => Promise<{ exitCode: number | null }>;
      };
    };
    s.setReply(() => ({ stdout: '/srv/app\n' }));
    const seen: string[] = [];
    const done = await result.operations.exec('pwd', '/Users/me/proj', { onData: (d) => seen.push(d.toString()) });

    expect(done.exitCode).toBe(0);
    expect(seen.join('')).toBe('/srv/app\n');
    expect(s.calls.at(-1)?.script).toBe("cd '/srv/app' || exit 1\npwd");
  });
});

describe('tools', () => {
  it('registers read, write, edit, bash, ls and find, with the grep guideline on bash', async () => {
    const s = setup();

    expect([...s.pi.tools.keys()].toSorted()).toStrictEqual(['bash', 'edit', 'find', 'ls', 'read', 'write']);
    expect(s.pi.tools.get('bash')?.promptGuidelines?.at(-1)).toContain('the grep tool is unavailable');
  });

  it('20: read spawns cat on the mapped path and returns the built-in shape', async () => {
    const s = await connected();
    const result = await s.pi.tools.get('read')?.execute('1', { path: 'src/a.ts' }, undefined, undefined, s.ctx);

    expect(result?.content).toStrictEqual([{ type: 'text', text: 'remote file\n' }]);

    const reads = s.calls.filter((call) => call.script.startsWith('cat -- '));

    expect(reads.at(-1)?.script).toBe("cat -- '/srv/app/src/a.ts'");
  });

  it('maps a path under the local cwd and leaves ~ to the remote shell', async () => {
    const s = await connected();
    await s.pi.tools.get('read')?.execute('1', { path: '/Users/me/proj/x.ts' }, undefined, undefined, s.ctx);
    await s.pi.tools.get('read')?.execute('2', { path: '~/notes.txt' }, undefined, undefined, s.ctx);
    const scripts = s.calls.map((call) => call.script);

    expect(scripts).toContain("cat -- '/srv/app/x.ts'");
    expect(scripts).toContain("cat -- ~/'notes.txt'");
  });

  it('21: write sends the content over stdin, through a temp file and mv', async () => {
    const s = await connected();
    const content = "secret ' $(rm -rf /) content";
    await s.pi.tools.get('write')?.execute('1', { path: 'out/new.txt', content }, undefined, undefined, s.ctx);
    const write = s.calls.find((call) => call.script.startsWith('cat > '));

    expect(write?.stdin.toString()).toBe(content);
    expect(write?.args.join(' ')).not.toContain('secret');
    expect(write?.script).toMatch(
      /^cat > '\/srv\/app\/out\/\.new\.txt\.pi-[0-9a-f]+' && mv -- '\/srv\/app\/out\/\.new\.txt\.pi-[0-9a-f]+' '\/srv\/app\/out\/new\.txt'/u,
    );
    expect(s.calls.some((call) => call.script === "mkdir -p -- '/srv/app/out'")).toBe(true);
  });

  it('edit reads and writes through the remote', async () => {
    const s = await connected();
    s.setReply((call) => (call.script.startsWith('cat -- ') ? { stdout: 'one two\n' } : {}));
    const result = await s.pi.tools
      .get('edit')
      ?.execute('1', { path: 'f.txt', edits: [{ oldText: 'two', newText: '2' }] }, undefined, undefined, s.ctx);

    expect(result?.content[0]?.text).toContain('Successfully');
    expect(s.calls.find((call) => call.script.startsWith('cat > '))?.stdin.toString()).toBe('one 2\n');
  });

  it('bash runs through ssh in the remote cwd and returns the output', async () => {
    const s = await connected();
    s.setReply(() => ({ stdout: 'hello\n' }));
    const result = await s.pi.tools.get('bash')?.execute('1', { command: 'echo hello' }, undefined, undefined, s.ctx);

    expect(result?.content[0]?.text).toContain('hello');
    expect(s.calls.at(-1)?.script).toBe("cd '/srv/app' || exit 1\necho hello");
  });

  it('22: aborting bash kills the ssh child and rejects', async () => {
    const s = await connected();
    s.setReply(() => ({ hang: true }));
    const controller = new AbortController();
    const pending = s.pi.tools.get('bash')?.execute('1', { command: 'sleep 99' }, controller.signal, undefined, s.ctx);
    await tick(20);
    controller.abort();

    await expect(pending).rejects.toThrow(/abort/iu);
    expect(s.calls.at(-1)?.killed).toBe(true);
  });

  it('ls lists a remote directory with one listing call', async () => {
    const s = await connected();
    s.setReply((call) => {
      if (call.script.startsWith('test -e')) {
        return {};
      }
      if (call.script.startsWith('if test -d')) {
        return { stdout: 'd\n' };
      }
      return call.script.startsWith('LC_ALL=C ls') ? { stdout: 'b.txt\nsrc/\n.git/\n' } : {};
    });
    const result = await s.pi.tools.get('ls')?.execute('1', {}, undefined, undefined, s.ctx);

    expect(result?.content[0]?.text).toBe('.git/\nb.txt\nsrc/');
    expect(s.calls.filter((call) => call.script.startsWith('if test -d'))).toHaveLength(1);
  });

  it('find runs rg --files remotely and relativizes the results', async () => {
    const s = await connected();
    s.setReply((call) => (call.script.includes('rg --files') ? { stdout: 'src/a.ts\nsrc/b.ts\n' } : {}));
    const result = await s.pi.tools.get('find')?.execute('1', { pattern: '*.ts' }, undefined, undefined, s.ctx);

    expect(result?.content[0]?.text).toBe('src/a.ts\nsrc/b.ts');

    const glob = s.calls.find((call) => call.script.includes('rg --files'));

    expect(glob?.script).toContain("cd '/srv/app' || exit 1");
    expect(glob?.script).toContain("--iglob '*.ts'");
    expect(glob?.script).toContain("--glob '!**/node_modules/**'");
  });

  it('23: a transport failure twice gives the lost-connection error and stays remote', async () => {
    const s = await connected();
    const before = s.calls.length;
    s.setReply(() => ({ code: 255, stderr: 'Connection timed out' }));

    await expect(s.pi.tools.get('read')?.execute('1', { path: 'a.ts' }, undefined, undefined, s.ctx)).rejects.toThrow(
      /connection to me@devbox lost \(Connection timed out\)/u,
    );
    expect(s.calls.length - before).toBe(2);
    expect(s.pi.activeTools).not.toContain('grep');

    await s.pi.command('ssh', '', s.ctx);

    expect(s.ui.notifications.at(-1)?.message).toContain('connected to me@devbox:/srv/app');
  });

  it('delegates to the local tool while not connected', async () => {
    const s = setup();
    await start(s);

    await expect(
      s.pi.tools.get('read')?.execute('1', { path: '/definitely/not/here.txt' }, undefined, undefined, s.ctx),
    ).rejects.toThrow(/ENOENT|not found|no such/iu);
    expect(s.calls).toHaveLength(0);
  });
});
