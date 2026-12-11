import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { runCommand } from '../src/exec.ts';
import { formatDirectory, formatFile } from '../src/outline/format.ts';
import { reexportTarget, resolvePackage } from '../src/outline/package.ts';
import { parseOutput } from '../src/outline/parse.ts';
import type { FileOutline } from '../src/outline/parse.ts';
import { PY_OUTLINE, TS_OUTLINE } from '../src/outline/scripts.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'outline');
const scripts = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'outline-'));
afterAll(() => {
  rmSync(scripts, { recursive: true, force: true });
});

async function outline(
  command: string,
  script: string,
  file: string,
  source: string,
): Promise<FileOutline> {
  const path = join(scripts, file);
  writeFileSync(path, source);
  const run = await runCommand(
    [
      command,
      path,
      join(FIXTURES, `sample.${file.endsWith('.py') ? 'py' : 'ts'}`),
    ],
    FIXTURES,
    60_000,
    undefined,
  );
  const parsed = parseOutput(run.stdout);
  if ('error' in parsed) {
    throw new Error(`${parsed.error}\n${run.stderr}`);
  }
  const [first] = parsed.files;
  if (!first) {
    throw new Error('no file in the output');
  }
  return first;
}

describe('outline of a TS file', async () => {
  const result = await outline(
    'node',
    TS_OUTLINE,
    'outline.mjs',
    script(TS_OUTLINE),
  );

  it('lists symbols with kinds, export flags and line ranges', () => {
    const top = result.symbols.map(({ children: _c, ...symbol }) => symbol);
    expect(top).toEqual([
      { name: 'greet', kind: 'function', exported: true, start: 1, end: 3 },
      { name: 'helper', kind: 'function', exported: true, start: 5, end: 7 },
      { name: 'Counter', kind: 'class', exported: true, start: 9, end: 24 },
      { name: 'total', kind: 'function', exported: true, start: 26, end: 26 },
      { name: 'Shape', kind: 'interface', exported: true, start: 28, end: 30 },
      { name: 'Id', kind: 'type', exported: true, start: 32, end: 32 },
      {
        name: 'Palette',
        kind: 'interface',
        exported: true,
        start: 34,
        end: 37,
      },
      {
        name: '* from ./other.ts',
        kind: 'reexport',
        exported: true,
        source: './other.ts',
        start: 40,
        end: 40,
      },
    ]);
  });

  it('lists class members under the class', () => {
    const counter = result.symbols.find((s) => s.name === 'Counter');
    expect(counter?.children).toEqual([
      {
        name: 'constructor',
        kind: 'constructor',
        exported: false,
        start: 12,
        end: 14,
      },
      {
        name: 'increment',
        kind: 'method',
        exported: false,
        start: 16,
        end: 19,
      },
      { name: 'double', kind: 'getter', exported: false, start: 21, end: 23 },
    ]);
  });

  it('formats counts first, then one line per symbol', () => {
    const text = formatFile(FIXTURES, result, 200);
    expect(text.split('\n').slice(0, 4)).toEqual([
      'outline: sample.ts: 11 symbols (8 exported)',
      'L1-3 export function greet',
      'L5-7 export function helper',
      'L9-24 export class Counter',
    ]);
    expect(text).toContain('  L16-19 method increment');
  });

  it('says when it truncated', () => {
    const text = formatFile(FIXTURES, result, 2);
    expect(text).toContain('[truncated: showing 2 of 11 symbols');
  });

  it('formats a directory as one line per file with its top-level exports', () => {
    const text = formatDirectory(FIXTURES, FIXTURES, [result], [], 200);
    expect(text).toBe(
      'outline: ./: 1 file, 11 symbols\nsample.ts: 11 symbols; exports: greet, helper, Counter, total, Shape, Id, Palette, * from ./other.ts',
    );
  });
});

const hasPython = spawnSync('python3', ['--version']).status === 0;

describe.skipIf(!hasPython)('outline of a Python file', async () => {
  const result = await outline(
    'python3',
    PY_OUTLINE,
    'outline.py',
    script(PY_OUTLINE),
  );

  it('lists functions, classes and methods; __all__ decides what is exported', () => {
    expect(result.symbols).toEqual([
      { name: 'LIMIT', kind: 'variable', exported: false, start: 5, end: 5 },
      { name: 'greet', kind: 'function', exported: true, start: 8, end: 9 },
      {
        name: '_helper',
        kind: 'function',
        exported: false,
        start: 12,
        end: 13,
      },
      {
        name: 'Counter',
        kind: 'class',
        exported: true,
        start: 16,
        end: 22,
        children: [
          {
            name: '__init__',
            kind: 'method',
            exported: false,
            start: 17,
            end: 18,
          },
          {
            name: 'double',
            kind: 'method',
            exported: false,
            start: 20,
            end: 22,
          },
        ],
      },
    ]);
  });
});

function script(source: string): string {
  return source;
}

describe('package resolution', () => {
  const root = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'outline-pkg-'));
  const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  write(
    'node_modules/exported/package.json',
    JSON.stringify({
      version: '2.1.0',
      exports: {
        '.': {
          import: { types: './dist/index.d.mts', default: './dist/index.mjs' },
        },
        './sub': './dist/sub.js',
      },
    }),
  );
  write(
    'node_modules/exported/dist/index.d.mts',
    "export * from './parts.mjs';\n",
  );
  write(
    'node_modules/exported/dist/parts.d.mts',
    'export declare const a: 1;\n',
  );
  write('node_modules/exported/dist/sub.js', 'export const b = 2;\n');
  write('node_modules/exported/dist/sub.d.ts', 'export declare const b: 2;\n');
  write(
    'node_modules/untyped/package.json',
    JSON.stringify({ version: '1.0.0', main: 'lib.js' }),
  );
  write('node_modules/untyped/lib.js', 'module.exports = {};\n');
  write(
    'node_modules/@scope/plain/package.json',
    JSON.stringify({ version: '0.1.0', main: 'main.js' }),
  );
  write('node_modules/@scope/plain/main.js', 'export const c = 3;\n');
  write(
    'node_modules/@types/scope__plain/package.json',
    JSON.stringify({ version: '0.1.1', types: 'index.d.ts' }),
  );
  write(
    'node_modules/@types/scope__plain/index.d.ts',
    'export declare const c: 3;\n',
  );
  const cwd = join(root, 'app', 'src');
  mkdirSync(cwd, { recursive: true });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('takes the types condition from exports, found from a subdirectory', () => {
    expect(resolvePackage('exported', cwd)).toMatchObject({
      version: '2.1.0',
      typed: true,
      entry: join(root, 'node_modules/exported/dist/index.d.mts'),
    });
  });

  it('finds the declaration beside a subpath export', () => {
    expect(resolvePackage('exported/sub', cwd).entry).toBe(
      join(root, 'node_modules/exported/dist/sub.d.ts'),
    );
  });

  it('falls back to @types, then to the JavaScript entry', () => {
    expect(resolvePackage('@scope/plain', cwd)).toMatchObject({
      version: '0.1.0',
      typed: true,
      entry: join(root, 'node_modules/@types/scope__plain/index.d.ts'),
    });
    expect(resolvePackage('untyped', cwd)).toMatchObject({
      typed: false,
      entry: join(root, 'node_modules/untyped/lib.js'),
    });
  });

  it('refuses paths and missing packages', () => {
    expect(() => resolvePackage('../etc', cwd)).toThrow(
      'is not a package name',
    );
    expect(() => resolvePackage('exported/../../x', cwd)).toThrow(
      'is not a package name',
    );
    expect(() => resolvePackage('missing', cwd)).toThrow('is not installed');
  });

  it('follows a relative re-export to its declaration inside the package only', () => {
    const pkg = join(root, 'node_modules/exported');
    const entry = join(pkg, 'dist/index.d.mts');
    expect(reexportTarget(entry, './parts.mjs', pkg)).toBe(
      join(pkg, 'dist/parts.d.mts'),
    );
    expect(reexportTarget(entry, '../../untyped/lib.js', pkg)).toBeUndefined();
    expect(reexportTarget(entry, 'other-package', pkg)).toBeUndefined();
  });
});
