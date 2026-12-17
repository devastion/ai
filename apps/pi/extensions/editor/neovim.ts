import { spawn } from 'node:child_process';
import { mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TUI } from '@earendil-works/pi-tui';

import { isPathWithin, privatePath, resolveToolPath } from '../../lib/path.ts';
import type { FileRef } from './cells.ts';

export type EditorTarget = FileRef | { code: string; language: string };

export async function openNeovim(
  tui: TUI,
  cwd: string,
  target: EditorTarget,
  active: () => boolean,
) {
  const args = ['--clean', '-n', '-i', 'NONE', '--cmd', 'set nomodeline'];
  let directory: string | undefined;
  try {
    if ('path' in target) {
      const path = resolveToolPath(target.path, cwd);
      if (!isPathWithin(cwd, path) || privatePath(path)) {
        throw new Error('Invalid path');
      }
      const file = await realpath(path);
      if (
        !isPathWithin(await realpath(cwd), file) ||
        privatePath(file) ||
        !(await stat(file)).isFile()
      ) {
        throw new Error('Invalid file');
      }
      if (!Number.isSafeInteger(target.line) || target.line < 1) {
        throw new Error('Invalid line');
      }
      args.push(`+${target.line}`, '--', file);
    } else {
      directory = await mkdtemp(join(tmpdir(), 'pi-vim-'));
      const extension = /^[a-z0-9]{1,16}$/u.test(target.language)
        ? target.language
        : 'txt';
      const file = join(directory, `snippet.${extension}`);
      await writeFile(file, target.code, { mode: 0o600 });
      args.push('-R', '--', file);
    }
    if (!active()) {
      return;
    }
    tui.stop();
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn('nvim', args, { stdio: 'inherit', cwd });
        child.once('error', reject);
        child.once('close', (status) =>
          status === 0
            ? resolve()
            : reject(new Error('Neovim exited unsuccessfully')),
        );
      });
    } finally {
      if (active()) {
        tui.start();
        tui.requestRender(true);
      }
    }
  } finally {
    if (directory) {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
