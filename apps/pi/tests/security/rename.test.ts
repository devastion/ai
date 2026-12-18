import {
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createEventBus,
  withFileMutationQueue,
} from '@earendil-works/pi-coding-agent';
import { expect, test, vi } from 'vitest';

import { sshRoutingQuery } from '../../lib/events.ts';
import { renamePlans } from '../../lib/rename.ts';

function fixture(cleanup: (fn: () => void) => void) {
  const cwd = mkdtempSync(join(tmpdir(), 'rename-'));
  cleanup(() => rmSync(cwd, { force: true, recursive: true }));
  const file = join(cwd, 'sample.ts');
  writeFileSync(file, 'const $a = $a1 + a + x$a + é$a;');
  const events = createEventBus();
  const plans = renamePlans(events);
  const ctx = { cwd, isProjectTrusted: () => true };
  const edit = vi.fn(async () => {});
  const preview = () => plans.preview(ctx, file, '$a', '$$');
  const apply = (id: string, confirm = async () => true) =>
    plans.apply(ctx, id, undefined, confirm, edit);
  return { ctx, file, events, plans, preview, apply, edit };
}

test('refuses private aliases, untrusted workspaces and shared targets', async ({
  onTestFinished,
}) => {
  const { plans, ctx, file, preview } = fixture(onTestFinished);
  const alias = join(ctx.cwd, 'sample.key');
  symlinkSync(file, alias);
  await expect(plans.preview(ctx, alias, 'a', 'b')).rejects.toThrow(/public/);
  await expect(
    plans.preview({ ...ctx, isProjectTrusted: () => false }, file, 'a', 'b'),
  ).rejects.toThrow(/trusted/);
  linkSync(file, join(ctx.cwd, 'shared.ts'));
  await expect(preview()).rejects.toThrow(/unshared/);
});

test('matches complete identifiers, replaces dollars literally and consumes a plan once', async ({
  onTestFinished,
}) => {
  const { preview, apply, edit, file } = fixture(onTestFinished);
  const { id, count } = await preview();
  expect(count).toBe(1);
  const first = apply(id);
  await expect(apply(id)).rejects.toThrow(/used/);
  await expect(first).resolves.toBe(true);
  expect(edit).toHaveBeenCalledTimes(1);
  expect(readFileSync(file, 'utf8')).toBe('const $$ = $a1 + a + x$a + é$a;');
});

test('preserves edits made while the user is reviewing the patch', async ({
  onTestFinished,
}) => {
  const { file, preview, apply, edit } = fixture(onTestFinished);
  const { id } = await preview();
  await expect(
    apply(id, async () => {
      writeFileSync(file, 'newer');
      return true;
    }),
  ).rejects.toThrow(/stale/);
  expect(edit).not.toHaveBeenCalled();
  expect(readFileSync(file, 'utf8')).toBe('newer');
});

test('rechecks exact bytes inside the Pi queue after authorization', async ({
  onTestFinished,
}) => {
  const { file, preview, apply, edit } = fixture(onTestFinished);
  const { id } = await preview();
  const authorized = Promise.withResolvers<void>();
  edit.mockImplementationOnce(async () => authorized.resolve());
  const changed = readFileSync(file, 'utf8') + '  ';
  await withFileMutationQueue(file, async () => {
    const pending = apply(id);
    await authorized.promise;
    writeFileSync(file, changed);
    return { pending };
  }).then(async ({ pending }) => {
    await expect(pending).rejects.toThrow(/stale/);
  });
  expect(readFileSync(file, 'utf8')).toBe(changed);
});

test('cancelled, expired, detached and SSH-routed plans cannot edit', async ({
  onTestFinished,
}) => {
  const { events, plans, preview, apply, edit } = fixture(onTestFinished);
  expect(await apply((await preview()).id, async () => false)).toBe(false);
  const expired = await preview();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301_000);
  await expect(apply(expired.id)).rejects.toThrow(/stale/);
  const active = await preview();
  await expect(
    apply(active.id, async () => {
      plans.clear();
      return true;
    }),
  ).rejects.toThrow();
  const local = await preview();
  events.on(sshRoutingQuery, (reply) => {
    if (typeof reply === 'function') {
      Reflect.apply(reply, undefined, []);
    }
  });
  await expect(apply(local.id)).rejects.toThrow(/local/);
  await expect(preview()).rejects.toThrow(/local/);
  expect(edit).not.toHaveBeenCalled();
});
