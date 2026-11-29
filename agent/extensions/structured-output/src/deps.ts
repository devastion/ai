import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { agentConfigPath } from '@devastion/pi-lib/config';

import type { SchemaFs } from './schemas.ts';

/** Everything that touches the machine, injected so tests can fake it. */
export type Deps = {
  readonly fs: SchemaFs;
  readonly globalDir: string;
  /** Creates missing parent directories and overwrites. */
  readonly writeOutput: (path: string, text: string) => void;
  readonly stderr: (text: string) => void;
};

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export function realDeps(): Deps {
  return {
    fs: {
      // oxlint-disable-next-line node/no-sync -- the injected SchemaFs contract is synchronous
      list: (dir) => attempt(() => readdirSync(dir)) ?? [],
      // oxlint-disable-next-line node/no-sync -- the injected SchemaFs contract is synchronous
      read: (path) => attempt(() => readFileSync(path, 'utf8')),
      // oxlint-disable-next-line node/no-sync -- the injected SchemaFs contract is synchronous
      size: (path) => attempt(() => statSync(path).size),
    },
    globalDir: agentConfigPath('schemas'),
    writeOutput: (path, text) => {
      // oxlint-disable-next-line node/no-sync -- written once when the run settles
      mkdirSync(dirname(path), { recursive: true });
      // oxlint-disable-next-line node/no-sync -- written once when the run settles
      writeFileSync(path, text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  };
}
