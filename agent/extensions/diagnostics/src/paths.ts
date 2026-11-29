import { matchesGlob, relative, sep } from 'node:path';

export function posixRelative(from: string, to: string): string {
  return relative(from, to).split(sep).join('/');
}

export function isOutside(rel: string): boolean {
  return rel === '..' || rel.startsWith('../') || rel === '';
}

export function matchesAny(rel: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchesGlob(rel, glob));
}
