import { basename, join, resolve } from 'node:path';

import { describeError, isRecord } from '@devastion/pi-lib';

import { schemaProblem } from './validate.ts';

const BYTES_PER_KB = 1024;
const MAX_SCHEMA_KB = 64;
export const MAX_SCHEMA_BYTES = MAX_SCHEMA_KB * BYTES_PER_KB;

export type SchemaSource = 'built-in' | 'global' | 'project' | 'file';

export type SchemaEntry = {
  readonly name: string;
  readonly schema: Record<string, unknown>;
  readonly source: SchemaSource;
  /** Absolute file path; set for source `file` only. */
  readonly path?: string;
  readonly description?: string;
};

/** What loading touches on disk, injected so tests can fake it. */
export type SchemaFs = {
  /** File names (not paths) in `dir`; empty when the directory does not exist. */
  readonly list: (dir: string) => string[];
  readonly read: (path: string) => string | undefined;
  readonly size: (path: string) => number | undefined;
};

export type Loaded = {
  readonly schemas: Map<string, SchemaEntry>;
  /** `<path> (<reason>)` per rejected file. */
  readonly skipped: string[];
};

export const SUMMARY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  description: 'A short summary of the work with concrete next steps.',
  properties: {
    headline: { type: 'string', description: 'Short title for the result' },
    summary: { type: 'string', description: 'One-paragraph summary' },
    actionItems: {
      type: 'array',
      items: { type: 'string' },
      description: 'Concrete next steps or key bullets',
    },
  },
  required: ['headline', 'summary', 'actionItems'],
};

function builtIn(): SchemaEntry {
  return {
    name: 'summary',
    schema: SUMMARY_SCHEMA,
    source: 'built-in',
    description: 'A short summary of the work with concrete next steps.',
  };
}

type Parsed =
  | { readonly ok: true; readonly entry: SchemaEntry }
  | { readonly ok: false; readonly reason: string };

/** Checks one schema file's text and turns it into an entry. */
export function parseSchemaText(
  text: string,
  name: string,
  source: SchemaSource,
  bytes: number = Buffer.byteLength(text),
): Parsed {
  if (bytes > MAX_SCHEMA_BYTES) {
    return { ok: false, reason: `larger than ${String(MAX_SCHEMA_KB)} KB` };
  }
  let schema: unknown;
  try {
    schema = JSON.parse(text);
  } catch (error: unknown) {
    return { ok: false, reason: `invalid JSON: ${describeError(error)}` };
  }
  const problem = schemaProblem(schema);
  if (problem !== undefined || !isRecord(schema)) {
    return { ok: false, reason: problem ?? 'not an object' };
  }
  const { description } = schema;
  return {
    ok: true,
    entry: {
      name,
      schema,
      source,
      ...(typeof description === 'string' && description !== '' ? { description } : {}),
    },
  };
}

const RESERVED_NAMES = new Set(['off', 'show']);

function readSchema(
  fs: SchemaFs,
  path: string,
  name: string,
  source: 'global' | 'project',
): Parsed {
  const size = fs.size(path);
  const text = size !== undefined && size > MAX_SCHEMA_BYTES ? '' : fs.read(path);
  return text === undefined
    ? { ok: false, reason: 'unreadable' }
    : parseSchemaText(text, name, source, size);
}

function loadDir(fs: SchemaFs, dir: string, source: 'global' | 'project', into: Loaded): void {
  for (const file of fs
    .list(dir)
    .filter((item) => item.endsWith('.json'))
    .toSorted()) {
    const path = join(dir, file);
    const name = file.slice(0, -'.json'.length);
    const parsed = RESERVED_NAMES.has(name)
      ? ({ ok: false, reason: 'reserved name' } as const)
      : readSchema(fs, path, name, source);
    if (parsed.ok) {
      into.schemas.set(name, parsed.entry);
    } else {
      into.skipped.push(`${path} (${parsed.reason})`);
    }
  }
}

/** Built-in `summary`, then the global schemas, then the project ones (same name replaces). */
export function loadSchemas(
  fs: SchemaFs,
  dirs: { readonly globalDir: string; readonly projectDir?: string | undefined },
): Loaded {
  const loaded: Loaded = { schemas: new Map([['summary', builtIn()]]), skipped: [] };
  loadDir(fs, dirs.globalDir, 'global', loaded);
  if (dirs.projectDir !== undefined) {
    loadDir(fs, dirs.projectDir, 'project', loaded);
  }
  return loaded;
}

export type Resolved =
  | { readonly ok: true; readonly entry: SchemaEntry }
  | { readonly ok: false; readonly error: string };

/** A path ends with `.json` or contains `/`; anything else is a name. */
export function isPathArgument(arg: string): boolean {
  return arg.endsWith('.json') || arg.includes('/');
}

/** Finds `arg` among the loaded schemas by name, or reads it as a file relative to `cwd`. */
export function resolveSchema(
  fs: SchemaFs,
  arg: string,
  context: { readonly loaded: Loaded; readonly cwd: string },
): Resolved {
  if (!isPathArgument(arg)) {
    const entry = context.loaded.schemas.get(arg);
    return entry === undefined
      ? { ok: false, error: `no schema named ${arg}` }
      : { ok: true, entry };
  }
  const path = resolve(context.cwd, arg);
  const size = fs.size(path);
  const text = size !== undefined && size > MAX_SCHEMA_BYTES ? '' : fs.read(path);
  if (text === undefined) {
    return { ok: false, error: `cannot read ${path}` };
  }
  const name = basename(path).replace(/\.json$/u, '');
  const parsed = parseSchemaText(text, name, 'file', size);
  return parsed.ok
    ? { ok: true, entry: { ...parsed.entry, path } }
    : { ok: false, error: `${path}: ${parsed.reason}` };
}
