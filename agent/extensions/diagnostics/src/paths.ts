import { homedir } from 'node:os';
import { join, matchesGlob, relative, resolve, sep } from 'node:path';

/** Same path handling as pi's built-in tools: a leading `@` is dropped and `~` is expanded. */
export function toolPath(input: string, cwd: string): string {
  const stripped = input.startsWith('@') ? input.slice(1) : input;
  const expanded =
    stripped === '~' || stripped.startsWith('~/') ? join(homedir(), stripped.slice(1)) : stripped;
  return resolve(cwd, expanded);
}

export function posixRelative(from: string, to: string): string {
  return relative(from, to).split(sep).join('/');
}

export function isOutside(rel: string): boolean {
  return rel === '..' || rel.startsWith('../') || rel === '';
}

export function matchesAny(rel: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchesGlob(rel, glob));
}
