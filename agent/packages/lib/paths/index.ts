import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/gu;
const FILE_URL_PREFIX = 'file://';
const TILDE_SLASH = '~/';

/** Returns the first accepted PATH candidate, ignoring empty entries rather than searching cwd. */
export function findOnPath(
  bin: string,
  path: string | undefined,
  isExecutable: (candidate: string) => boolean,
): string | undefined {
  for (const dir of (path ?? '').split(delimiter)) {
    if (dir !== '') {
      const candidate = join(dir, bin);
      if (isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

/**
 * The path handling of pi's built-in tools (`resolveToCwd`): Unicode spaces become spaces, a
 * leading `@` is dropped, `~` and `~/` expand to the home directory and `file://` URLs become
 * paths. Mirrors pi 1.7.0 `utils/paths.js`; keep in step on a pi upgrade.
 */
export function toolPath(input: string, cwd: string): string {
  let path = input.replaceAll(UNICODE_SPACES, ' ');
  if (path.startsWith('@')) {
    path = path.slice(1);
  }
  if (path === '~') {
    path = homedir();
  } else if (path.startsWith(TILDE_SLASH)) {
    path = join(homedir(), path.slice(TILDE_SLASH.length));
  } else if (path.startsWith(FILE_URL_PREFIX)) {
    path = fileURLToPath(path);
  }
  return isAbsolute(path) ? resolve(path) : resolve(cwd, path);
}
