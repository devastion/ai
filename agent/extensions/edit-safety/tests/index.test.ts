/* oxlint-disable vitest/prefer-strict-boolean-matchers -- it contradicts prefer-to-be-truthy and prefer-to-be-falsy */
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SSH_STATUS_EVENT } from '@devastion/pi-lib';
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
    expect(reply?.block).toBeTruthy();
    expect(reply?.reason?.includes('changed outside this session')).toBeTruthy();
    expect(h.core.entries.map((entry) => entry.type)).toStrictEqual(['edit-safety:block']);
    await h.read(path);
    await expect(h.edit(path)).resolves.toBeUndefined();
  });

  it('4: blocks a write to an existing file that was never read', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    const reply = await h.write(path);
    expect(reply?.block).toBeTruthy();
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
    put('a.ts', 'one formatted', 2000);
    await h.afterBash('prettier --write a.ts');
    await expect(h.edit(path)).resolves.toBeUndefined();
    const reply = await h.write(path);
    expect(reply?.block).toBeTruthy();
    expect(reply?.reason?.includes('`prettier --write a.ts`')).toBeTruthy();
  });

  it('8: blocks after a subagent edited the file', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(path);
    put('a.ts', 'subagent', 2000);
    const reply = await h.edit(path);
    expect(reply?.block).toBeTruthy();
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
    expect(reply?.block).toBeTruthy();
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
    expect(reply?.block).toBeTruthy();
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
    expect(reply?.block).toBeTruthy();
    await expect(h.write(c)).resolves.toBeUndefined();
  });

  it('/edit-safety off disables the checks and no args shows the blocks', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.write(path);
    await h.command('');
    expect(h.notifications.at(-1)?.message.includes('1 blocks')).toBeTruthy();
    await h.command('off');
    await expect(h.write(path)).resolves.toBeUndefined();
    await h.command('on');
    const reply = await h.write(path);
    expect(reply?.block).toBeTruthy();
  });
});

describe('edit-safety path forms', () => {
  let home = '';
  let saved: string | undefined;

  beforeEach(() => {
    const made = mkdtempSync(join(tmpdir(), 'edit-safety-home-'));
    home = realpathSync(made);
    saved = process.env['HOME'];
    process.env['HOME'] = home;
    dir = home;
  });

  afterEach(() => {
    if (saved === undefined) {
      delete process.env['HOME'];
    } else {
      process.env['HOME'] = saved;
    }
    rmSync(home, { recursive: true, force: true });
  });

  it('tracks `@a.ts` and `a.ts` as the same file', async () => {
    const h = await started();
    put('a.ts', 'one', 1000);
    await h.read('@a.ts');
    await expect(h.write('a.ts')).resolves.toBeUndefined();
    put('a.ts', 'two', 2000);
    const reply = await h.write('a.ts');
    expect(reply?.block).toBeTruthy();
  });

  it('blocks a write to `~/…` after an outside change', async () => {
    const h = await started();
    put('a.ts', 'one', 1000);
    await h.read('~/a.ts');
    await expect(h.write(join(home, 'a.ts'))).resolves.toBeUndefined();
    put('a.ts', 'two', 2000);
    const reply = await h.write('~/a.ts');
    expect(reply?.block).toBeTruthy();
  });

  it('treats a `file://` path like the plain path', async () => {
    const h = await started();
    const path = put('a.ts', 'one', 1000);
    await h.read(`file://${path}`);
    put('a.ts', 'two', 2000);
    const reply = await h.edit(path);
    expect(reply?.block).toBeTruthy();
  });

  it('normalises Unicode spaces', async () => {
    const h = await started();
    const path = put('my file.ts', 'one', 1000);
    await h.read(path.replace('my file', 'my\u00A0file'));
    put('my file.ts', 'two', 2000);
    const reply = await h.edit(path);
    expect(reply?.block).toBeTruthy();
  });
});
