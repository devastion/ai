/* oxlint-disable eslint/func-style, eslint/require-await, promise/param-names, unicorn/no-null, vitest/prefer-to-be-truthy, max-lines -- integration scenarios drive a fake pi through several steps each, with hand-built deferred runs and JSON fixtures */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { METRICS_EVENT, SSH_STATUS_EVENT } from '@devastion/pi-lib';
import { CONFIG_DIR_NAME } from '@earendil-works/pi-coding-agent';
import { afterEach, describe, expect, it } from 'vitest';

import { createDiagnostics } from '../src/index.ts';
import { createHarness, flush, ok } from './fake-pi.ts';
import type { Harness, HarnessOptions } from './fake-pi.ts';

const ERR_A = "src/a.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.";
const ERR_B = 'src/b.ts(3,1): error TS2554: Expected 2 arguments, but got 1.';

type Content = { content: Array<{ type: string; text: string }> };

async function setup(options: HarnessOptions = {}): Promise<Harness> {
  const h = createHarness(options);
  createDiagnostics(h.core.api, h.deps);
  await h.start();
  await h.agentStart();
  return h;
}

/** Queues an edit result, lets the debounce window pass and returns the handler's result. */
async function edit(h: Harness, path: string, extra?: Parameters<Harness['result']>[1]): Promise<Content | undefined> {
  const pending = h.result(path, extra);
  await h.clock.advance(200);
  return (await pending) as Content | undefined;
}

const text = (r: Content | undefined): string => r?.content.map((c) => c.text).join('\n') ?? '';

describe('diagnostics wiring', () => {
  it('appends an A block to a failed edit and keeps the original content', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    const r = await edit(h, '/repo/src/a.ts');
    expect(r?.content[0]?.text).toBe('edited');
    expect(text(r)).toContain('<diagnostics checker="tsc" file="src/a.ts" count="1">');
    expect(text(r)).toContain('src/a.ts:12:5 error TS2322');
    expect(h.calls[0]?.command).toBe('/repo/node_modules/.bin/tsc');
    expect(h.calls[0]?.args).toContain('--noEmit');
  });

  it('accepts a relative path and the write tool', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    expect(text(await edit(h, '@src/a.ts', { tool: 'write' }))).toContain('count="1"');
  });

  it('runs tsc once for parallel edits and gives only one result the B block', async () => {
    let output = '';
    const h = await setup({ respond: () => ok(output) });
    await edit(h, '/repo/src/a.ts');
    output = [ERR_A, ERR_B].join('\n');
    h.calls.length = 0;
    const pending = ['a', 'c', 'd'].map(async (n) => h.result(`/repo/src/${n}.ts`));
    await h.clock.advance(200);
    const results = (await Promise.all(pending)) as Array<Content | undefined>;
    expect(h.calls).toHaveLength(1);
    const withElsewhere = results.filter((r) => text(r).includes('scope="new-elsewhere"'));
    expect(withElsewhere).toHaveLength(1);
    expect(text(withElsewhere[0])).toContain('src/b.ts:3:1');
    expect(text(results[0])).toContain('file="src/a.ts"');
    expect(text(results[1])).not.toContain('file="src/a.ts"');
  });

  it('reports no B block on the first run of an agent run', async () => {
    const h = await setup({ respond: () => ok([ERR_A, ERR_B].join('\n')) });
    const r = await edit(h, '/repo/src/a.ts');
    expect(text(r)).not.toContain('new-elsewhere');
    expect(text(r)).not.toContain('src/b.ts');
  });

  it('reports an error introduced elsewhere by a later run', async () => {
    let output = ERR_A;
    const h = await setup({ respond: () => ok(output) });
    await edit(h, '/repo/src/a.ts');
    output = [ERR_A, ERR_B].join('\n');
    expect(text(await edit(h, '/repo/src/c.ts'))).toContain('scope="new-elsewhere"');
  });

  it('confirms a file that became clean', async () => {
    let output = ERR_A;
    const h = await setup({ respond: () => ok(output) });
    await edit(h, '/repo/src/a.ts');
    output = '';
    expect(text(await edit(h, '/repo/src/a.ts'))).toContain('count="0">clean');
  });

  it('starts a second run after the first ends and never runs two at once', async () => {
    const releases: Array<() => void> = [];
    const h = await setup({
      respond: async () =>
        new Promise((done) => {
          releases.push(() => {
            done(ok(''));
          });
        }),
    });
    const first = h.result('/repo/src/a.ts');
    await h.clock.advance(200);
    expect(h.calls).toHaveLength(1);
    const second = h.result('/repo/src/b.ts');
    await h.clock.advance(1000);
    expect(h.calls).toHaveLength(1);
    releases[0]?.();
    await flush();
    expect(h.calls).toHaveLength(2);
    releases[1]?.();
    await Promise.all([first, second]);
  });

  it('does nothing for a failed edit or a non-matching file', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    await expect(edit(h, '/repo/src/a.ts', { isError: true })).resolves.toBeUndefined();
    await expect(edit(h, '/repo/README.md')).resolves.toBeUndefined();
    await expect(edit(h, '/elsewhere/a.ts')).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(0);
  });

  it('answers with a pending line after maxWaitMs and delivers the blocks as a steer message', async () => {
    const releases: Array<() => void> = [];
    const h = await setup({
      respond: async () =>
        new Promise((done) => {
          releases.push(() => {
            done(ok(ERR_A));
          });
        }),
    });
    const pending = h.result('/repo/src/a.ts');
    await h.clock.advance(200);
    await h.clock.advance(20_000);
    const r = (await pending) as Content;
    expect(text(r)).toContain('<diagnostics checker="tsc" status="pending"/>');
    expect(h.messages).toHaveLength(0);
    releases[0]?.();
    await flush();
    expect(h.messages).toHaveLength(1);
    expect(h.messages[0]?.options).toStrictEqual({ deliverAs: 'steer' });
    expect(h.messages[0]?.message['customType']).toBe('diagnostics');
    expect(h.messages[0]?.message['content']).toContain('src/a.ts:12:5');
  });

  it('delivers a nested (codemode) call by steer message only', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    const r = await edit(h, '/repo/src/a.ts', { parent: 'outer' });
    expect(r).toBeUndefined();
    await h.clock.advance(0);
    expect(h.messages).toHaveLength(1);
  });

  it('reports a timeout', async () => {
    const h = await setup({
      respond: () => ({ stdout: '', stderr: '', code: 143, killed: true, truncated: false }),
    });
    expect(text(await edit(h, '/repo/src/a.ts'))).toContain(
      '<diagnostics checker="tsc" status="timeout">Not checked: tsc exceeded 60 s.</diagnostics>',
    );
  });

  it('reports a crash with the first stderr line', async () => {
    const h = await setup({
      respond: () => ({ stdout: '', stderr: 'boom\nmore', code: 2, killed: false, truncated: false }),
    });
    expect(text(await edit(h, '/repo/src/a.ts'))).toContain('status="failed">Not checked: boom.');
  });

  it('disables a checker whose binary is missing and tells the user once', async () => {
    const h = await setup({ bins: [] });
    await expect(edit(h, '/repo/src/a.ts')).resolves.toBeUndefined();
    await expect(edit(h, '/repo/src/b.ts')).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(0);
    expect(h.notifications).toStrictEqual([
      { message: 'diagnostics: tsc not found for /repo; tsc disabled', type: 'warning' },
    ]);
  });

  it('runs nothing while ssh is active and resumes afterwards', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    h.core.events.emit(SSH_STATUS_EVENT, { active: { path: '/srv' } });
    expect(h.statuses.get('diagnostics')).toBe('diag off (ssh)');
    await expect(edit(h, '/repo/src/a.ts')).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(0);
    h.core.events.emit(SSH_STATUS_EVENT, { active: null });
    expect(text(await edit(h, '/repo/src/a.ts'))).toContain('count="1"');
  });

  it('runs nothing after /diagnostics off and resumes after on', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    await h.core.command('diagnostics', 'off', h.ctx());
    expect(h.statuses.get('diagnostics')).toBe('diag off');
    await expect(edit(h, '/repo/src/a.ts')).resolves.toBeUndefined();
    await h.core.command('diagnostics', 'on', h.ctx());
    expect(text(await edit(h, '/repo/src/a.ts'))).toContain('count="1"');
  });

  it('kills the run on abort and appends nothing', async () => {
    const controller = new AbortController();
    const h = await setup({
      respond: async (call) =>
        new Promise((done) => {
          call.options?.signal?.addEventListener('abort', () => {
            done({ stdout: '', stderr: '', code: 143, killed: true, truncated: false });
          });
        }),
    });
    const pending = h.result('/repo/src/a.ts', { signal: controller.signal });
    await h.clock.advance(200);
    controller.abort();
    expect(h.calls[0]?.options?.signal?.aborted).toBe(true);
    await expect(pending).resolves.toBeUndefined();
  });

  it('clears baselines for a new agent run', async () => {
    let output = ERR_A;
    const h = await setup({ respond: () => ok(output) });
    await edit(h, '/repo/src/a.ts');
    await h.settle();
    await h.agentStart();
    output = [ERR_A, ERR_B].join('\n');
    expect(text(await edit(h, '/repo/src/a.ts'))).not.toContain('new-elsewhere');
  });

  it('sets the status from the last run', async () => {
    let output = ERR_A;
    const h = await setup({ respond: () => ok(output) });
    expect(h.statuses.get('diagnostics')).toBeUndefined();
    await edit(h, '/repo/src/a.ts');
    expect(h.statuses.get('diagnostics')).toBe('✗ 1');
    output = '';
    await edit(h, '/repo/src/a.ts');
    expect(h.statuses.get('diagnostics')).toBe('✓');
  });

  it('/diagnostics runs on the changed set and lists checkers', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    await edit(h, '/repo/src/a.ts');
    h.notifications.length = 0;
    const done = h.core.command('diagnostics', '', h.ctx());
    await h.clock.advance(200);
    await done;
    expect(h.notifications[0]?.message).toContain('src/a.ts:12:5');
    await h.core.command('diagnostics', 'checkers', h.ctx());
    expect(h.notifications.at(-1)?.message).toContain('tsc: enabled; /repo');
  });
});

describe('project config trust', () => {
  let dir: string | undefined;

  afterEach(async () => {
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
      dir = undefined;
    }
  });

  async function projectWith(config: unknown): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), 'diag-'));
    await mkdir(join(dir, CONFIG_DIR_NAME), { recursive: true });
    await writeFile(join(dir, CONFIG_DIR_NAME, 'diagnostics.json'), JSON.stringify(config));
    return dir;
  }

  it('does not read the project file of an untrusted project', async () => {
    const cwd = await projectWith({ enabled: false });
    const h = await setup({
      cwd,
      trusted: false,
      files: { [join(cwd, 'tsconfig.json')]: '{}' },
      bins: [join(cwd, 'node_modules/.bin/tsc'), '/usr/bin/tsc'],
      respond: () => ok(ERR_A),
    });
    // Untrusted: the project's own tsc binary must not run either, and enabled:false is ignored.
    expect(h.statuses.get('diagnostics')).toBeUndefined();
    expect(h.notifications).toStrictEqual([]);
  });

  it('reads the project file of a trusted project', async () => {
    const cwd = await projectWith({ enabled: false });
    const h = await setup({
      cwd,
      trusted: true,
      files: { [join(cwd, 'tsconfig.json')]: '{}' },
      bins: [join(cwd, 'node_modules/.bin/tsc')],
      respond: () => ok(ERR_A),
    });
    expect(h.statuses.get('diagnostics')).toBe('diag off');
    await expect(edit(h, join(cwd, 'src/a.ts'))).resolves.toBeUndefined();
  });
});

describe('diagnostics metrics event', () => {
  it('emits the checker, error count and duration of a run', async () => {
    const h = await setup({ respond: () => ok(ERR_A) });
    const seen: unknown[] = [];
    h.core.api.events.on(METRICS_EVENT, (data) => {
      seen.push(data);
    });
    await edit(h, '/repo/src/a.ts');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ ext: 'diagnostics', name: 'run', data: { checker: 'tsc', errors: 1 } });
    expect((seen[0] as { data: { durationMs: unknown } }).data.durationMs).toBeTypeOf('number');
  });
});
