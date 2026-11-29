import { realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, matchesGlob as nodeMatchesGlob, resolve, sep } from 'node:path';

const HOME_PREFIX_LENGTH = 2;

export type PathDeps = {
  /** Resolve symlinks; must throw an error with `code: 'ENOENT'` for a missing path. */
  readonly realpath: (target: string) => string;
  readonly homedir: () => string;
  readonly tmpdir: () => string;
  /** Match globs without regard to case (macOS and Windows file systems). */
  readonly caseInsensitive: boolean;
};

export const nodePathDeps: PathDeps = {
  // decide() is synchronous by design (spec §10), so it needs the sync call.
  // oxlint-disable-next-line node/no-sync -- tool_call policy must stay a pure, synchronous function
  realpath: (target) => realpathSync(target),
  homedir: () => homedir(),
  tmpdir: () => tmpdir(),
  caseInsensitive: process.platform === 'darwin' || process.platform === 'win32',
};

const MISSING_CODES = new Set(['ENOENT', 'ENOTDIR']);

function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    MISSING_CODES.has(error.code)
  );
}

export function expandHome(raw: string, home: string): string {
  if (raw === '~') {
    return home;
  }
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return join(home, raw.slice(HOME_PREFIX_LENGTH));
  }
  return raw;
}

/** Expand `~` and `$HOME`, make absolute against `cwd`, normalise `.` and `..`. No file system access. */
export function resolveLexical(raw: string, cwd: string, deps: PathDeps): string {
  const home = deps.homedir();
  const withHome = raw.replace(/^\$\{?HOME\}?(?=\/|$)/u, '~');
  return resolve(cwd, expandHome(withHome, home));
}

/** Symlink-free form of an absolute path; a missing tail resolves through its deepest parent. */
export function realpathExisting(absolute: string, deps: PathDeps): string {
  try {
    return deps.realpath(absolute);
  } catch (error: unknown) {
    const parent = dirname(absolute);
    if (!isMissing(error) || parent === absolute) {
      throw error;
    }
    return join(realpathExisting(parent, deps), basename(absolute));
  }
}

/**
 * Absolute, symlink-free form of `raw`. A path that does not exist yet resolves through its
 * deepest existing parent. A dangling symlink is treated as a missing path.
 */
export function resolvePath(raw: string, cwd: string, deps: PathDeps = nodePathDeps): string {
  return realpathExisting(resolveLexical(raw, cwd, deps), deps);
}

export function isInsideRoots(resolved: string, roots: readonly string[]): boolean {
  return roots.some((root) => {
    const prefix = root.endsWith(sep) ? root : root + sep;
    return resolved === root || resolved.startsWith(prefix);
  });
}

/** The working directory, the configured extra roots and the OS temp directory, all resolved. */
export function allowedRoots(
  cwd: string,
  extraRoots: readonly string[],
  deps: PathDeps = nodePathDeps,
): string[] {
  const roots = [cwd, ...extraRoots, deps.tmpdir()].map((root) => resolvePath(root, cwd, deps));
  return [...new Set(roots)];
}

/** Glob match on an absolute path. A leading `~` in the glob means the home directory. */
export function matchesGlob(target: string, glob: string, deps: PathDeps): boolean {
  const expanded = expandHome(glob, deps.homedir());
  return deps.caseInsensitive
    ? nodeMatchesGlob(target.toLowerCase(), expanded.toLowerCase())
    : nodeMatchesGlob(target, expanded);
}
