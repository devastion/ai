import { delimiter, dirname, join } from 'node:path';

import { isInside } from './roots.ts';

export type BinFs = { readonly isExecutable: (path: string) => boolean };

export type ResolveContext = {
  readonly fs: BinFs;
  readonly env: { readonly PATH?: string | undefined };
  readonly cwd: string;
  /** Untrusted projects must not run binaries that live inside the project. */
  readonly trusted: boolean;
};

function projectCandidates(bin: string, root: string): string[] {
  const candidates: string[] = [];
  let dir = root;
  for (;;) {
    candidates.push(join(dir, 'node_modules', '.bin', bin));
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  candidates.push(join(root, '.venv', 'bin', bin));
  return candidates;
}

function pathCandidates(bin: string, pathVar: string): string[] {
  return pathVar
    .split(delimiter)
    .filter((entry) => entry !== '')
    .map((entry) => join(entry, bin));
}

/**
 * First hit wins: `node_modules/.bin` from `root` up to the filesystem root, then
 * `<root>/.venv/bin`, then PATH. Nothing is spawned and nothing is downloaded.
 */
export function resolveBin(bin: string, root: string, ctx: ResolveContext): string | undefined {
  const candidates = [...projectCandidates(bin, root), ...pathCandidates(bin, ctx.env.PATH ?? '')];
  return candidates.find(
    (path) => (ctx.trusted || !isInside(path, ctx.cwd)) && ctx.fs.isExecutable(path),
  );
}
