import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { METRICS_EVENT, SSH_STATUS_EVENT, SSH_STATUS_REQUEST_EVENT } from '@devastion/pi-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

let dir = '';

function put(name: string, content: string, mtimeSec: number): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  utimesSync(path, mtimeSec, mtimeSec);
  return path;
}

async function started(config?: string): Promise<ReturnType<typeof createHarness>> {
  const h = createHarness(dir, config);
  await h.start();
  return h;
}

describe('edit-safety', () => {
  beforeEach(() => {
    const made = mkdtempSync(join(tmpdir(), 'edit-safety-idx-'));
    dir = realpathSync(made);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('1: allows an edit after a read', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    await expect(h.edit(path)).resolves.toBeUndefined();
  });

  it('2 and 3: blocks after an outside change until the agent re-reads', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    put('a.ts', 'edited by you', 2000);
    const reply = await h.edit(path);
    expect(reply).toMatchObject({ block: true });
    expect(reply?.reason).toContain('changed outside this session');
    expect(h.core.entries.map((entry) => entry.type)).toStrictEqual(['edit-safety:block']);
    await h.read(path);
    await expect(h.edit(path)).resolves.toBeUndefined();
  });

  it('4: blocks a write to an existing file that was never read', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
  });

  it('4: allows that write when requireReadBeforeWrite is false', async () => {
    const configFile = join(dir, 'cfg.json');
    writeFileSync(configFile, JSON.stringify({ requireReadBeforeWrite: false }));
    const h = await started(configFile);
    const path = put('a.ts', 'one', 1000);
    await expect(h.write(path)).resolves.toBeUndefined();
  });

  it('5: allows a write to a new file', async () => {
    const h = await started();
    await expect(h.write(join(dir, 'new.ts'))).resolves.toBeUndefined();
  });

  it('6 and 7: after bash, edit is allowed and write is blocked with the command', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    await h.bash('prettier --write a.ts', () => {
      put('a.ts', 'one formatted', 2000);
    });
    await expect(h.edit(path)).resolves.toBeUndefined();
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
    expect(reply?.reason).toContain('`prettier --write a.ts`');
  });

  it('8: blocks after a subagent edited the file', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    put('a.ts', 'subagent', 2000);
    const reply = await h.edit(path);
    expect(reply).toMatchObject({ block: true });
  });

  it('an outside edit before bash stays outside after `pnpm test`', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    put('a.ts', 'by you', 2000);
    await h.bash('pnpm test');
    const reply = await h.edit(path);
    expect(reply?.reason).toContain('changed outside this session');
  });

  it('an outside edit during bash is marked as bash', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    await h.bash('pnpm test', () => {
      put('a.ts', 'by you', 2000);
    });
    await expect(h.edit(path)).resolves.toBeUndefined();
  });

  it('re-hashes after a failed bash call', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    await h.bash(
      'prettier --write a.ts && false',
      () => {
        put('a.ts', 'formatted', 2000);
      },
      true,
    );
    await expect(h.edit(path)).resolves.toBeUndefined();
    const reply = await h.write(path);
    expect(reply?.reason).toContain('was changed by your command');
  });

  it('/edit-safety off keeps tracking, so `on` checks against the earlier read', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.command('off');
    await h.read(path);
    put('a.ts', 'two', 2000);
    await h.command('on');
    const reply = await h.edit(path);
    expect(reply).toMatchObject({ block: true });
  });

  it('`on` says so when the config disables the extension', async () => {
    const configFile = join(dir, 'cfg.json');
    writeFileSync(configFile, JSON.stringify({ enabled: false }));
    const h = await started(configFile);
    const path = put('a.ts', 'one', 1000);
    await h.command('on');
    expect(h.notifications.at(-1)?.message).toContain('disabled in the config');
    await expect(h.write(path)).resolves.toBeUndefined();
  });

  it('ssh on then off re-enables the checks and tracking', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/remote' } });
    await h.read(path);
    // oxlint-disable-next-line unicorn/no-null -- the ssh status payload uses null for no session
    h.core.events.emit(SSH_STATUS_EVENT, { active: null });
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
    await h.read(path);
    await expect(h.write(path)).resolves.toBeUndefined();
  });

  it('asks for the ssh status at session start', async () => {
    const h = createHarness(dir);
    let requests = 0;
    h.core.events.on(SSH_STATUS_REQUEST_EVENT, () => {
      requests += 1;
    });
    await h.start();
    expect(requests).toBe(1);
  });

  it('with the default cap, the 1001st file evicts the first', async () => {
    const h = await started();
    const paths: string[] = [];
    for (let i = 0; i < 1001; i += 1) {
      paths.push(put(`f${String(i)}.ts`, String(i), 1000));
    }
    for (const path of paths) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- reads run in order
      await h.read(path);
    }
    const first = await h.write(paths[0] ?? '');
    expect(first).toMatchObject({ block: true });
    await expect(h.write(paths[1000] ?? '')).resolves.toBeUndefined();
    await expect(h.write(paths[1] ?? '')).resolves.toBeUndefined();
  });

  it('allows an edit after the agent’s own edit and write results', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    put('a.ts', 'two', 2000);
    await h.afterEdit(path);
    await expect(h.edit(path)).resolves.toBeUndefined();
    put('a.ts', 'three', 3000);
    await h.afterWrite(path);
    await expect(h.write(path)).resolves.toBeUndefined();
  });

  it('does not record a failed read', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.core.emit('tool_result', { toolName: 'read', input: { path }, isError: true, content: [] }, h.ctx);
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
  });

  it('9: does not track a file over the size limit', async () => {
    const configFile = join(dir, 'cfg.json');
    writeFileSync(configFile, JSON.stringify({ maxFileSizeMB: 0.00001 }));
    const h = await started(configFile);
    const path = put('big.ts', 'x'.repeat(100), 1000);
    await h.read(path);
    put('big.ts', 'y'.repeat(100), 2000);
    await expect(h.edit(path)).resolves.toBeUndefined();
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
  });

  it('10: does nothing while ssh is active', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/remote' } });
    await expect(h.write(path)).resolves.toBeUndefined();
  });

  it('11: evicts the least recently used file past maxTrackedFiles', async () => {
    const configFile = join(dir, 'cfg.json');
    writeFileSync(configFile, JSON.stringify({ maxTrackedFiles: 2 }));
    const h = await started(configFile);
    const a = put('a.ts', 'a', 1000);
    const b = put('b.ts', 'b', 1000);
    const c = put('c.ts', 'c', 1000);
    await h.read(a);
    await h.read(b);
    await h.read(c);
    const reply = await h.write(a);
    expect(reply).toMatchObject({ block: true });
    await expect(h.write(c)).resolves.toBeUndefined();
  });

  it('/edit-safety off disables the checks and no args shows the blocks', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.write(path);
    await h.command('');
    expect(h.notifications.at(-1)?.message).toContain('1 blocks');
    await h.command('off');
    await expect(h.write(path)).resolves.toBeUndefined();
    await h.command('on');
    const reply = await h.write(path);
    expect(reply).toMatchObject({ block: true });
  });
});

describe('edit-safety metrics event', () => {
  it('emits a reason code, never the message or path', async () => {
    const made = mkdtempSync(join(tmpdir(), 'edit-safety-metric-'));
    try {
      dir = realpathSync(made);
      const h = await started();
      const seen: unknown[] = [];
      h.core.api.events.on(METRICS_EVENT, (data) => {
        seen.push(data);
      });
      const path = put('a.ts', 'one', 1000);
      await h.read(path);
      put('a.ts', 'edited by you', 2000);
      await h.edit(path);
      expect(seen).toStrictEqual([{ ext: 'edit-safety', name: 'block', data: { reason: 'outside-change' } }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
