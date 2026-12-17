import { existsSync, realpathSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { isPathWithin, privatePath } from '../../lib/path.ts';
import type { Policy } from './policy.ts';

const agent = realpathSync(resolve(import.meta.dirname, '../..'));

function bubblewrap() {
  const path = [
    '/usr/bin/bwrap',
    '/run/current-system/sw/bin/bwrap',
    '/bin/bwrap',
  ].find(existsSync);
  if (path) {
    return path;
  }
  for (const dir of process.env.PATH?.split(':') ?? []) {
    const candidate = join(dir, 'bwrap');
    if (dir.startsWith('/') && existsSync(candidate)) {
      const target = realpathSync(candidate);
      if (/^\/nix\/store\/[^/]+-bubblewrap-[^/]+\/bin\/bwrap$/u.test(target)) {
        return target;
      }
    }
  }
  throw new Error('Sandbox unavailable: install bubblewrap (bwrap).');
}

async function overlays(
  policy: Policy,
  args: Array<string>,
  signal: AbortSignal,
) {
  const pending = [policy.root];
  while (pending.length) {
    signal.throwIfAborted();
    const dir = pending.pop();
    if (!dir) {
      break;
    }
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const hidden = privatePath(path);
      const protectedEntry =
        /^\.(git|pi)$/iu.test(entry.name) ||
        (policy.mode === 'strict' && path === agent);
      if (entry.isSymbolicLink()) {
        if (hidden || protectedEntry) {
          throw new Error(
            'Sandbox cannot safely mount a symlink at a protected path.',
          );
        }
        continue;
      }
      if (hidden || entry.isSocket() || entry.isFIFO()) {
        if (entry.isDirectory()) {
          args.push('--tmpfs', path, '--remount-ro', path);
        } else {
          args.push('--ro-bind', '/dev/null', path);
        }
        continue;
      }
      if (protectedEntry) {
        args.push('--ro-bind', path, path);
      }
      if (entry.isDirectory()) {
        pending.push(path);
      }
    }
  }
}

export async function linux(
  policy: Policy,
  signal: AbortSignal,
  executable = bubblewrap(),
) {
  const { root, shell, mode, scratch } = policy;
  const args = [
    '--unshare-user',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-net',
    '--disable-userns',
    '--new-session',
    '--die-with-parent',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
    '--tmpfs',
    '/tmp',
    '--dir',
    join(scratch, 'home'),
  ];
  const system = [
    '/bin',
    '/lib',
    '/lib64',
    '/usr/bin',
    '/usr/lib',
    '/usr/lib64',
    '/usr/share',
    '/etc/ld.so.cache',
    '/etc/localtime',
  ];
  if (mode !== 'strict' || shell.startsWith('/nix/store/')) {
    system.push('/nix/store');
  }
  for (const path of system) {
    args.push('--ro-bind-try', path, path);
  }
  const readonly =
    mode === 'readonly' || (mode === 'strict' && isPathWithin(agent, root));
  args.push(readonly ? '--ro-bind' : '--bind', root, root);
  await overlays(policy, args, signal);
  args.push('--chdir', root, '--', shell, '-c');
  return { executable, args };
}
