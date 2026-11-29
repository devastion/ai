/* oxlint-disable vitest/prefer-strict-boolean-matchers -- it contradicts prefer-to-be-truthy and prefer-to-be-falsy */
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHarness } from './fake-pi.ts';

let dir = '';

function put(name: string, content: string, mtimeSec: number): string {
  const path = join(dir, name);
  writeFileSync(path, content);
  utimesSync(path, mtimeSec, mtimeSec);
  return path;
}

async function started(): Promise<ReturnType<typeof createHarness>> {
  const h = createHarness(dir);
  await h.start();
  return h;
}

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
