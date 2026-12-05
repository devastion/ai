import { dirname, isAbsolute, join } from 'node:path';

import { findOnPath } from '@devastion/pi-lib';

import { isInside } from './roots.ts';

export type BinFs = {
  readonly isExecutable: (path: string) => boolean;
  readonly realpath: (path: string) => string | undefined;
};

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

function outsideProject(path: string, project: string, ctx: ResolveContext): string | undefined {
  if (!isAbsolute(path) || isInside(path, ctx.cwd) || isInside(path, project)) {
    return undefined;
  }
  const canonical = ctx.fs.realpath(path);
  return canonical !== undefined && isAbsolute(canonical) && !isInside(canonical, project)
    ? canonical
    : undefined;
}

/**
 * First hit wins: `node_modules/.bin` from `root` up to the filesystem root, then
 * `<root>/.venv/bin`, then PATH. Nothing is spawned and nothing is downloaded.
 */
export function resolveBin(bin: string, root: string, ctx: ResolveContext): string | undefined {
  const project = ctx.trusted ? undefined : ctx.fs.realpath(ctx.cwd);
  if (!ctx.trusted && project === undefined) {
    return undefined;
  }
  let resolved: string | undefined;
  function usable(path: string): boolean {
    const candidate = project === undefined ? path : outsideProject(path, project, ctx);
    if (candidate !== undefined && ctx.fs.isExecutable(candidate)) {
      resolved = candidate;
      return true;
    }
    return false;
  }
  if (!projectCandidates(bin, root).some((path) => usable(path))) {
    findOnPath(bin, ctx.env.PATH, usable);
  }
  return resolved;
}
