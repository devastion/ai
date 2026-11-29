import { homedir } from 'node:os';
import { isAbsolute, join, matchesGlob, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Rule = {
  /** File name, e.g. `sql.md`. */
  readonly file: string;
  readonly source: 'global' | 'project';
  readonly description: string;
  readonly globs: readonly string[];
  readonly body: string;
};

export type Matched = { readonly rule: Rule; readonly glob: string };

/**
 * Same path handling as pi's built-in tools: a leading `@` is dropped, `file://` URLs are
 * converted and `~` is expanded. Copied from the diagnostics extension's `toolPath`.
 */
export function toolPath(input: string, cwd: string): string {
  const stripped = input.startsWith('@') ? input.slice(1) : input;
  const local = stripped.startsWith('file://') ? fileURLToPath(stripped) : stripped;
  const expanded =
    local === '~' || local.startsWith('~/') ? join(homedir(), local.slice(1)) : local;
  return resolve(cwd, expanded);
}

/** The path relative to `cwd`, or undefined when it is `cwd` itself or outside it. */
export function relativeTo(cwd: string, path: string): string | undefined {
  const rel = relative(cwd, toolPath(path, cwd));
  if (rel === '' || rel === '..' || rel.startsWith('../') || isAbsolute(rel)) {
    return undefined;
  }
  return rel;
}

/**
 * The rules whose globs match `path`, or `path` as a directory (so `ls migrations` matches
 * `migrations/**`), with the first glob that matched, in file-name order. */
export function matchRules(rules: readonly Rule[], cwd: string, path: string): Matched[] {
  const rel = relativeTo(cwd, path);
  if (rel === undefined) {
    return [];
  }
  const matched: Matched[] = [];
  for (const rule of rules) {
    const glob = rule.globs.find(
      (candidate) => matchesGlob(rel, candidate) || matchesGlob(`${rel}/`, candidate),
    );
    if (glob !== undefined) {
      matched.push({ rule, glob });
    }
  }
  return matched.toSorted((a, b) => a.rule.file.localeCompare(b.rule.file));
}
