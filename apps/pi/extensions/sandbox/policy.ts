import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { isPathWithin, privatePath } from '../../lib/path.ts';

export const modes = ['workspace', 'readonly', 'strict', 'off'] as const;
export type SandboxMode = (typeof modes)[number];
export type Policy = {
  root: string;
  mode: Exclude<SandboxMode, 'off'>;
  scratch: string;
  shell: string;
  env: NodeJS.ProcessEnv;
};

export function parseMode(value: unknown) {
  return modes.find((mode) => mode === value);
}

function searchPath(strict: boolean) {
  const dirs = new Set<string>();
  if (!strict || !existsSync('/bin/bash')) {
    for (const dir of process.env.PATH?.split(delimiter) ?? []) {
      if (!dir.startsWith('/')) {
        continue;
      }
      try {
        const path = realpathSync(dir);
        if (path.startsWith('/nix/store/') && path.endsWith('/bin')) {
          dirs.add(path);
        }
      } catch {
        // Skip PATH entries that cannot be resolved; they add nothing to the sandbox.
      }
    }
  }
  return [...dirs, '/usr/bin', '/bin'].join(delimiter);
}

export function policy(
  mode: Policy['mode'],
  cwd: string,
  scratch: string,
  shellPath?: string,
): Policy {
  const root = realpathSync(cwd);
  if (
    isPathWithin(root, realpathSync(homedir())) ||
    privatePath(root) ||
    /\/(?:\.git|\.pi)(?:\/|$)/iu.test(root) ||
    [
      '/tmp',
      '/private/tmp',
      '/var',
      '/private/var',
      '/nix',
      '/usr',
      '/etc',
      '/dev',
      '/proc',
      '/sys',
      '/run',
    ].includes(root)
  ) {
    throw new Error(
      'Sandbox requires a project directory, not a system, home or private directory.',
    );
  }
  const shell = realpathSync(
    shellPath ??
      (existsSync('/bin/bash')
        ? '/bin/bash'
        : '/run/current-system/sw/bin/bash'),
  );
  const home = join(scratch, 'home');
  return {
    root,
    mode,
    scratch,
    shell,
    env: {
      PATH: searchPath(mode === 'strict'),
      HOME: home,
      TMPDIR: scratch,
      XDG_CACHE_HOME: join(home, '.cache'),
      LANG: 'en_US.UTF-8',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_TERMINAL_PROMPT: '0',
    },
  };
}
