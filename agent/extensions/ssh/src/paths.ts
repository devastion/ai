import { posix } from 'node:path';

/**
 * pi's built-in tools expand `~` against the local home before an operation sees the path.
 * The tool wrappers swap a leading `~` for this prefix so it survives, and `mapPath` turns it
 * back into `~` for the remote shell.
 */
export const HOME_MARKER = '/.pi-ssh-home';
const HOME_PREFIX = '~/';

export type PathContext = {
  readonly localCwd: string;
  readonly remoteCwd: string;
};

/** Replaces a leading `~` in a tool input path with `HOME_MARKER`. */
export function protectTilde(path: string): string {
  if (path === '~') {
    return HOME_MARKER;
  }
  return path.startsWith(HOME_PREFIX) ? `${HOME_MARKER}/${path.slice(HOME_PREFIX.length)}` : path;
}

/** True when `path` is `root` or inside it, compared on path segments. */
function isUnder(root: string, path: string): boolean {
  const normalized = root.length > 1 && root.endsWith('/') ? root.slice(0, -1) : root;
  return path === normalized || path.startsWith(`${normalized}/`);
}

function restoreTilde(path: string): string | undefined {
  if (path === HOME_MARKER) {
    return '~';
  }
  if (path.startsWith(`${HOME_MARKER}/`)) {
    return `~${path.slice(HOME_MARKER.length)}`;
  }
  return path === '~' || path.startsWith(HOME_PREFIX) ? path : undefined;
}

/** Maps a path from a tool call to a path on the remote machine. */
export function mapPath(path: string, context: PathContext): string {
  const tilde = restoreTilde(path);
  if (tilde !== undefined) {
    return tilde;
  }
  if (!path.startsWith('/')) {
    return posix.resolve(context.remoteCwd, path);
  }
  return isUnder(context.localCwd, path)
    ? posix.resolve(context.remoteCwd, posix.relative(context.localCwd, path))
    : path;
}
