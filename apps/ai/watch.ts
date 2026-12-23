import { watch } from 'node:fs';
import { join } from 'node:path';

import type { DomainDefinition } from '../../domains/registry.ts';
import type { Io } from './cli.ts';
import { buildDist } from './dist.ts';

// Editors save in bursts (temp file, rename, chmod); build once per burst.
const settleMs = 100;

/**
 * Builds `dist/` now and again whenever a file under `domains/` changes,
 * until `close` is called. A failed build is reported and watching goes on.
 */
export function watchBuild(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
  names: ReadonlyArray<string>,
  io: Io,
): { close: () => void } {
  const build = () => {
    try {
      buildDist(root, domains, names, io);
    } catch (error) {
      io.stderr(`${error instanceof Error ? error.message : error}\n`);
    }
  };
  build();
  let timer: NodeJS.Timeout | undefined;
  const watcher = watch(join(root, 'domains'), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(build, settleMs);
  });
  watcher.on('error', (error) => {
    io.stderr(`Cannot watch domains/: ${error.message}\n`);
  });
  return {
    close: () => {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
