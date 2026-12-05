import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFakePiCore } from '@devastion/pi-lib/testing';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { describe, expect, it, vi } from 'vitest';

import type { Core } from '../src/core.ts';
import { installDesk, readDeskSettings } from '../src/desk.ts';

describe('piDesk', () => {
  it('requires a project config and parses exact permission flags', async () => {
    const root = await mkdtemp(join(tmpdir(), 'desk-test-'));
    try {
      await expect(readDeskSettings(root)).resolves.toBeUndefined();

      await mkdir(join(root, '.pi'));
      await writeFile(
        join(root, '.pi/hs-desk.json'),
        JSON.stringify({ allowScreenshots: true, allowClipboard: 'true' }),
      );

      await expect(readDeskSettings(root)).resolves.toStrictEqual({ allowScreenshots: true, allowClipboard: false });

      await writeFile(join(root, '.pi/hs-desk.json'), '[]');

      await expect(readDeskSettings(root)).rejects.toThrow('Invalid PiDesk project config');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('caches separate consent, denies without UI and hides transport errors', async () => {
    type Tool = {
      name: string;
      execute: (
        id: string,
        args: object,
        signal: undefined,
        update: undefined,
        ctx: ExtensionContext,
      ) => Promise<{ isError?: boolean }>;
    };
    const pi = createFakePiCore<Tool>();
    const rpc = vi.fn<() => Promise<{ text: string }>>().mockResolvedValue({ text: 'ok' });
    installDesk(pi.api, { bridgeRpc: rpc } as unknown as Core, { allowScreenshots: true, allowClipboard: true });
    const confirm = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const ctx = { cwd: '/project', hasUI: true, ui: { confirm } } as unknown as ExtensionContext;
    function run(name: string, args: object = {}, context = ctx): Promise<{ isError?: boolean }> {
      const tool = pi.tools.get(name);
      if (!tool) {
        throw new Error(`Missing tool ${name}`);
      }
      return tool.execute('id', args, undefined, undefined, context);
    }
    const windowScreenshot = await run('desk_screenshot_window', { app: 'Safari' });

    expect(windowScreenshot.isError).toStrictEqual(true);

    const screenScreenshot = await run('desk_screenshot_screen');

    expect(screenScreenshot.isError).toStrictEqual(true);
    // oxlint-disable-next-line vitest/prefer-called-once -- prefer-called-times requires this form.
    expect(confirm).toHaveBeenCalledTimes(1);

    const firstClipboard = await run('desk_read_clipboard');

    expect(firstClipboard.isError).toBeUndefined();

    const secondClipboard = await run('desk_read_clipboard');

    expect(secondClipboard.isError).toBeUndefined();
    expect(confirm).toHaveBeenCalledTimes(2);

    rpc.mockRejectedValueOnce(new Error('secret transport failure'));
    const failure = await run('desk_notify', { title: 'test' });

    expect(failure.isError).toStrictEqual(true);
    expect(JSON.stringify(failure)).not.toContain('secret');

    await pi.emit('session_start', {}, ctx);
    const noUi = { ...ctx, hasUI: false };
    const noUiOcr = await run('desk_ocr', {}, noUi);

    expect(noUiOcr.isError).toStrictEqual(true);
  });
});
