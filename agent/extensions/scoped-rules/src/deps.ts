/* oxlint-disable node/no-sync -- the injected LoadFs contract is synchronous */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { isRecord } from '@devastion/pi-lib';
import { CONFIG_DIR_NAME, getAgentDir } from '@earendil-works/pi-coding-agent';

import type { LoadFs } from './load.ts';

export type Deps = {
  readonly fs: LoadFs;
  readonly globalDir: () => string;
  readonly projectDir: (cwd: string) => string;
};

export const realDeps: Deps = {
  fs: {
    listMarkdown: (dir) => {
      try {
        return readdirSync(dir)
          .filter((name) => name.endsWith('.md'))
          .toSorted();
      } catch (error) {
        if (isRecord(error) && error['code'] === 'ENOENT') {
          return [];
        }
        throw error;
      }
    },
    readFile: (path) => readFileSync(path, 'utf8'),
    join,
  },
  globalDir: () => join(getAgentDir(), 'rules'),
  projectDir: (cwd) => join(cwd, CONFIG_DIR_NAME, 'rules'),
};
