import { parseFrontmatter } from '@earendil-works/pi-coding-agent';

import { RULE_BODY_LIMIT, truncateWithMarker } from './format.ts';
import type { Rule } from './match.ts';

export type LoadFs = {
  /** File names in `dir`; empty when the directory does not exist. */
  readonly listMarkdown: (dir: string) => string[];
  readonly readFile: (path: string) => string;
  readonly join: (dir: string, file: string) => string;
};

export type Loaded = {
  rules: Rule[];
  /** Files that were skipped, and why. */
  skipped: string[];
  /** Rules that were loaded with a change, e.g. truncated. */
  warnings: string[];
};

type Dirs = { readonly globalDir: string; readonly projectDir?: string | undefined };

function parseGlobs(value: unknown): string[] | undefined {
  const list = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(list) || list.length === 0) {
    return undefined;
  }
  const globs = list.filter((glob: unknown): glob is string => typeof glob === 'string');
  return globs.length === list.length && globs.every((glob) => glob.trim() !== '')
    ? globs
    : undefined;
}

/** The file name and globs go into `<rules file="…" applies-to="…">`, so they cannot hold a quote. */
function quoteProblem(file: string, globs: readonly string[]): string | undefined {
  if (file.includes('"') || file.includes('\n')) {
    return 'file name contains a quote';
  }
  return globs.some((glob) => glob.includes('"') || glob.includes('\n'))
    ? 'a glob contains a quote'
    : undefined;
}

type Sink = { readonly skipped: string[]; readonly warnings: string[] };

type Origin = { readonly dir: string; readonly source: Rule['source'] };

function parseRule(fs: LoadFs, origin: Origin, file: string, out: Sink): Rule | undefined {
  const { dir, source } = origin;
  let parsed: ReturnType<typeof parseFrontmatter>;
  try {
    parsed = parseFrontmatter(fs.readFile(fs.join(dir, file)));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    out.skipped.push(`scoped-rules: skipped ${source} rule ${file}: ${reason}`);
    return undefined;
  }
  const { description } = parsed.frontmatter;
  const globs = parseGlobs(parsed.frontmatter['globs']);
  if (typeof description !== 'string' || description.trim() === '') {
    out.skipped.push(`scoped-rules: skipped ${source} rule ${file}: missing description`);
    return undefined;
  }
  if (globs === undefined) {
    out.skipped.push(
      `scoped-rules: skipped ${source} rule ${file}: globs must be a list of strings`,
    );
    return undefined;
  }
  const quoted = quoteProblem(file, globs);
  if (quoted !== undefined) {
    out.skipped.push(`scoped-rules: skipped ${source} rule ${file}: ${quoted}`);
    return undefined;
  }
  const body = parsed.body.trim();
  const limited = truncateWithMarker(body, RULE_BODY_LIMIT);
  if (limited !== body) {
    out.warnings.push(
      `scoped-rules: ${source} rule ${file} is over ${String(RULE_BODY_LIMIT)} bytes and was truncated`,
    );
  }
  return { file, source, description: description.trim(), globs, body: limited };
}

function loadDir(fs: LoadFs, dir: string, source: Rule['source'], out: Sink): Map<string, Rule> {
  const rules = new Map<string, Rule>();
  let files: string[];
  try {
    files = fs.listMarkdown(dir);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    out.skipped.push(`scoped-rules: cannot read ${dir}: ${reason}`);
    return rules;
  }
  for (const file of files) {
    const rule = parseRule(fs, { dir, source }, file, out);
    if (rule !== undefined) {
      rules.set(file, rule);
    }
  }
  return rules;
}

/**
 * Reads the global rules and, when `projectDir` is given (a trusted project), the project rules.
 * A project rule replaces a global one with the same file name. Rules come back in file-name
 * order; an invalid file is skipped and listed in `skipped` (scoped-rules spec §3).
 */
export function loadRules(fs: LoadFs, dirs: Dirs): Loaded {
  const out: Sink = { skipped: [], warnings: [] };
  const merged = loadDir(fs, dirs.globalDir, 'global', out);
  if (dirs.projectDir !== undefined) {
    for (const [file, rule] of loadDir(fs, dirs.projectDir, 'project', out)) {
      merged.set(file, rule);
    }
  }
  const rules = [...merged.values()].toSorted((a, b) => a.file.localeCompare(b.file));
  return { rules, skipped: out.skipped, warnings: out.warnings };
}
