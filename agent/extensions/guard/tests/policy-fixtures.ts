import type { PathDeps } from '../src/paths.ts';

function enoent(): Error {
  return Object.assign(new Error('missing'), { code: 'ENOENT' });
}

/** `/repo/link-to-etc` is a symlink to `/etc`; every other path is missing except the roots. */
export const deps: PathDeps = {
  realpath: (target) => {
    if (target === '/' || target === '/repo' || target === '/etc') {
      return target;
    }
    if (target.startsWith('/repo/link-to-etc')) {
      return target.replace('/repo/link-to-etc', '/etc');
    }
    throw enoent();
  },
  homedir: () => '/home/u',
  tmpdir: () => '/tmp',
  caseInsensitive: false,
};

export const PLACE = { cwd: '/repo', deps } as const;
