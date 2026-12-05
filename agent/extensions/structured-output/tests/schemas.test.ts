import { describe, expect, it } from 'vitest';

import { loadSchemas, MAX_SCHEMA_BYTES, resolveSchema, SUMMARY_SCHEMA } from '../src/schemas.ts';
import type { SchemaFs } from '../src/schemas.ts';
import { schemaProblem, validateValue } from '../src/validate.ts';

function fsOf(files: Record<string, string>): SchemaFs {
  return {
    list: (dir) =>
      Object.keys(files)
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => path.slice(dir.length + 1)),
    read: (path) => files[path],
    size: (path) => files[path]?.length,
  };
}

const OBJ = JSON.stringify({ type: 'object', description: 'D', properties: {} });

describe('loadSchemas', () => {
  it('starts with the built-in summary and lets project replace global', () => {
    const fs = fsOf({ '/g/a.json': OBJ, '/g/b.json': OBJ, '/p/a.json': OBJ, '/g/readme.md': 'x' });
    const { schemas, skipped } = loadSchemas(fs, { globalDir: '/g', projectDir: '/p' });

    expect(skipped).toStrictEqual([]);
    expect([...schemas.keys()]).toStrictEqual(['summary', 'a', 'b']);
    expect(schemas.get('a')?.source).toBe('project');
    expect(schemas.get('b')?.source).toBe('global');
    expect(schemas.get('a')?.description).toBe('D');
    expect(schemas.get('summary')?.schema).toStrictEqual(SUMMARY_SCHEMA);
  });

  it('skips a file over 64 KB without reading it, and unreadable files', () => {
    const fs: SchemaFs = {
      list: () => ['big.json', 'gone.json'],
      read: (path) => {
        if (path.endsWith('gone.json')) {
          return;
        }
        throw new Error(`must not read ${path}`);
      },
      size: (path) => (path.endsWith('big.json') ? MAX_SCHEMA_BYTES + 1 : undefined),
    };
    const { skipped } = loadSchemas(fs, { globalDir: '/g' });

    expect(skipped).toStrictEqual(['/g/big.json (larger than 64 KB)', '/g/gone.json (unreadable)']);
  });

  it('skips invalid JSON, non-object roots, bad properties and external refs', () => {
    const fs = fsOf({
      '/g/a.json': '{',
      '/g/b.json': '{"type":"string"}',
      '/g/c.json': '{"type":"object","properties":[]}',
      '/g/d.json': '{"type":"object","properties":{"x":{"$ref":"other.json"}}}',
      '/g/e.json': '{"type":"object","properties":{"x":{"$ref":"#/$defs/y"}},"$defs":{"y":{"type":"string"}}}',
    });
    const { schemas, skipped } = loadSchemas(fs, { globalDir: '/g' });

    expect(skipped).toHaveLength(4);
    expect([...schemas.keys()]).toContain('e');
  });
});

describe('resolveSchema', () => {
  const loaded = loadSchemas(fsOf({ '/g/a.json': OBJ }), { globalDir: '/g' });
  const fs = fsOf({ '/cwd/dir/x.json': OBJ, '/cwd/bad.json': '[]' });

  it('finds a name or reads a path relative to cwd', () => {
    expect(resolveSchema(fs, 'a', { loaded, cwd: '/cwd' })).toMatchObject({ ok: true });

    const byPath = resolveSchema(fs, 'dir/x.json', { loaded, cwd: '/cwd' });

    expect(byPath).toMatchObject({ ok: true, entry: { name: 'x', source: 'file' } });
  });

  it('reports unknown names, unreadable and invalid files', () => {
    expect(resolveSchema(fs, 'zzz', { loaded, cwd: '/cwd' })).toStrictEqual({
      ok: false,
      error: 'no schema named zzz',
    });
    expect(resolveSchema(fs, 'nope.json', { loaded, cwd: '/cwd' })).toMatchObject({ ok: false });
    expect(resolveSchema(fs, 'bad.json', { loaded, cwd: '/cwd' })).toMatchObject({ ok: false });
  });
});

describe('validate', () => {
  it('lists at most five errors as path: message', () => {
    const schema = {
      type: 'object',
      properties: Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((key) => [key, { type: 'string' }])),
    };

    expect(validateValue(schema, { a: 1 })).toStrictEqual(['/a: must be string']);

    const many = validateValue(schema, { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 });

    expect(many).toHaveLength(5);
    expect(validateValue(schema, 'x')[0]).toMatch(/^\/: /u);
    expect(validateValue(schema, {})).toStrictEqual([]);
  });

  it('describes why a schema is unusable', () => {
    expect(schemaProblem({ type: 'object' })).toBeUndefined();
    expect(schemaProblem(0)).toContain('root');
    expect(schemaProblem({ type: 'object', properties: 1 })).toContain('properties');
    expect(schemaProblem({ type: 'object', items: [{ $ref: 'http://x' }] })).toContain('external');
  });
});
