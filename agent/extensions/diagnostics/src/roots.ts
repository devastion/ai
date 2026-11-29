import { dirname, join, sep } from 'node:path';

export type RootFs = {
  readonly exists: (path: string) => boolean;
  readonly read: (path: string) => string | undefined;
};

/** Decides whether a marker file that exists really configures its checker. */
export type AcceptMarker = (markerPath: string, fs: RootFs) => boolean;

function isWithin(dir: string, limit: string): boolean {
  return dir === limit || dir.startsWith(limit.endsWith(sep) ? limit : `${limit}${sep}`);
}

function holdsMarker(
  dir: string,
  markers: readonly string[],
  configures: (path: string) => boolean,
): boolean {
  return markers.some((marker) => configures(join(dir, marker)));
}

/**
 * The nearest directory at or above `file` that holds one of `markers`, never above `limit`.
 * `undefined` when there is none or when `file` lies outside `limit`.
 */
// oxlint-disable-next-line max-params -- the positional signature is the contract the callers and tests use
export function findRoot(
  file: string,
  markers: readonly string[],
  limit: string,
  fs: RootFs,
  accept?: AcceptMarker,
): string | undefined {
  function configures(path: string): boolean {
    return fs.exists(path) && (accept === undefined || accept(path, fs));
  }
  let dir = dirname(file);
  while (isWithin(dir, limit)) {
    if (holdsMarker(dir, markers, configures)) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return undefined;
}

export function isInside(path: string, dir: string): boolean {
  return isWithin(path, dir);
}
