import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

const MAX_NAME_LENGTH = 40;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const SAFE_SHELL_WORD = /^[\w@%+=:,./-]+$/u;

/** Why `name` cannot be a worktree name, or `undefined` when it can (worktree spec §3). */
export function validateName(name: string, existing: readonly string[]): string | undefined {
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    return `Worktree name must be 1-${MAX_NAME_LENGTH} characters.`;
  }
  if (!KEBAB.test(name)) {
    return `Worktree name "${name}" is not kebab-case (lowercase letters, digits and single dashes).`;
  }
  if (existing.includes(name)) {
    return `Worktree "${name}" already exists.`;
  }
  return undefined;
}

/** `<parent of repo>/<repo name>.worktrees`, unless the config sets `root`. */
export function worktreeRoot(mainCheckout: string, configured: string): string {
  return configured === ''
    ? join(dirname(mainCheckout), `${basename(mainCheckout)}.worktrees`)
    : configured;
}

/** The configured `root` with a leading `~` expanded; `undefined` when it is not absolute. */
export function expandRoot(configured: string, home: string): string | undefined {
  const expanded =
    configured === '~' || configured.startsWith('~/')
      ? join(home, configured.slice(1))
      : configured;
  return isAbsolute(expanded) ? resolve(expanded) : undefined;
}

export function worktreeDir(root: string, name: string): string {
  return join(root, name);
}

export function branchName(prefix: string, name: string): string {
  return `${prefix}${name}`;
}

/** The worktree name for a directory directly under `root`, else `undefined`. */
export function nameFromDir(root: string, dir: string): string | undefined {
  return dirname(dir) === root ? basename(dir) : undefined;
}

function shellWord(text: string): string {
  return SAFE_SHELL_WORD.test(text) ? text : `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

/** The command that starts pi in `dir`. */
export function resumeCommand(dir: string): string {
  return `cd ${shellWord(dir)} && pi`;
}
