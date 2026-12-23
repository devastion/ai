import { watch } from 'node:fs';
import { join } from 'node:path';

import type { DomainDefinition } from '../../domains/registry.ts';
import type { Io } from './cli.ts';
import { buildDist } from './dist.ts';
import { describeError } from './error-message.ts';

// Editors save in bursts (temp file, rename, chmod); build once per burst.
const settleMs = 100;

/**
 * Builds `dist/` now and again whenever a file under `domains/` changes,
 * until `close` is called. A failed build is reported and watching goes on.
 */
export function watchBuild(options: {
  readonly root: string;
  readonly domains: ReadonlyArray<DomainDefinition>;
  readonly names: ReadonlyArray<string>;
  readonly io: Io;
}): { close: () => void } {
  const { root, io } = options;
  const build = (): void => {
    try {
      buildDist(options);
    } catch (error) {
      io.stderr(`${describeError(error)}\n`);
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
