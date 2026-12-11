import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { runCommand } from '../src/exec.ts';
import { formatReferences } from '../src/references/format.ts';
import { parseReferences } from '../src/references/parse.ts';
import type { ReferencesResult } from '../src/references/parse.ts';
import { REFERENCES_SCRIPT } from '../src/references/script.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'references');
const scripts = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'references-'));
const script = join(scripts, 'references.mjs');
writeFileSync(script, REFERENCES_SCRIPT);
afterAll(() => {
  rmSync(scripts, { recursive: true, force: true });
});

async function lookup(...args: Array<string>): Promise<ReferencesResult> {
  const run = await runCommand(
    ['node', script, ...args],
    FIXTURE,
    60_000,
    undefined,
  );
  const parsed = parseReferences(run.stdout);
  if ('error' in parsed) {
    throw new Error(`${parsed.error}\n${run.stderr}`);
  }
  return parsed;
}

const where = (result: ReferencesResult): Array<string> =>
  result.references
    .map((r) => `${r.file.slice(FIXTURE.length + 1)}:${r.line}`)
    .toSorted();

describe('references script', () => {
  it('finds the definition, imports, calls and uses under a renamed import, but not a shadowing local', async () => {
    const result = await lookup('src/cart.ts', 'total');
    expect(result.definitions).toMatchObject([
      { file: join(FIXTURE, 'src/cart.ts'), line: 1, kind: 'function' },
    ]);
    expect(where(result)).toEqual([
      'src/cart.ts:1',
      'src/checkout.ts:1',
      'src/checkout.ts:4',
      'src/report.ts:1',
      'src/report.ts:1',
      'src/report.ts:5',
    ]);
    const imported = result.references.find((r) => r.import);
    expect(imported).toMatchObject({ line: 1, write: false });
  });

  it('starts from a use in another file, and picks the occurrence on the given line', async () => {
    const fromUse = await lookup('src/checkout.ts', 'total', '4');
    expect(where(fromUse)).toContain('src/cart.ts:1');
    const local = await lookup('src/report.ts', 'total', '4');
    expect(where(local)).toEqual(['src/report.ts:4', 'src/report.ts:5']);
  });

  it('picks a member by its class when the symbol is qualified', async () => {
    const circle = await lookup('src/shapes.ts', 'Circle.area');
    expect(circle.definitions).toMatchObject([{ line: 8, kind: 'method' }]);
    expect(where(circle)).toEqual(['src/shapes.ts:15', 'src/shapes.ts:8']);
    const run = await runCommand(
      ['node', script, 'src/shapes.ts', 'Triangle.area'],
      FIXTURE,
      60_000,
      undefined,
    );
    expect(parseReferences(run.stdout)).toEqual({
      error:
        'no area inside Triangle in src/shapes.ts; pass line to pick an occurrence',
    });
  });

  it('reports a missing identifier with the lines where the name does appear', async () => {
    const run = await runCommand(
      ['node', script, 'src/report.ts', 'total', '2'],
      FIXTURE,
      60_000,
      undefined,
    );
    expect(parseReferences(run.stdout)).toEqual({
      error:
        'no identifier named total on line 2 of src/report.ts; it appears on line 1, 4, 5',
    });
  });
});

describe('formatReferences', () => {
  it('lists counts first, then references grouped by file with marks', () => {
    const text = formatReferences(
      '/p',
      {
        symbol: 'total',
        line: 1,
        config: '/p/tsconfig.json',
        searched: 3,
        definitions: [
          {
            file: '/p/src/cart.ts',
            line: 1,
            column: 17,
            text: '',
            kind: 'function',
            name: 'total',
          },
        ],
        references: [
          {
            file: '/p/src/cart.ts',
            line: 1,
            column: 17,
            text: 'export function total() {',
            write: true,
            definition: true,
            import: false,
          },
          {
            file: '/p/src/checkout.ts',
            line: 1,
            column: 10,
            text: "import { total } from './cart.ts';",
            write: false,
            definition: false,
            import: true,
          },
          {
            file: '/p/src/checkout.ts',
            line: 4,
            column: 3,
            text: 'total();',
            write: false,
            definition: false,
            import: false,
          },
        ],
      },
      2,
    );
    expect(text.split('\n')).toEqual([
      'references: total (function defined at src/cart.ts:1): 3 references in 2 files (searched tsconfig.json, 3 files)',
      'src/cart.ts',
      '  L1:17 [definition] export function total() {',
      'src/checkout.ts',
      "  L1:10 [import] import { total } from './cart.ts';",
      '[truncated: showing 2 of 3 references]',
    ]);
  });
});
