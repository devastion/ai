/* oxlint-disable unicorn/no-null -- the fixtures are captured ruff JSON, which contains null */
// Captured output of real checkers (see the parser file headers for versions). Kept as strings:
// a `.ts` fixture with type errors would break the repository typecheck.

export const TSC_OUTPUT = [
  "a.ts(1,7): error TS2322: Type 'string' is not assignable to type 'number'.",
  "a.ts(2,54): error TS2339: Property 'b' does not exist on type '{ a: number; }'.",
  '',
].join('\n');

export const TSC_CONTINUATION = [
  "src/a.ts(3,1): error TS2345: Argument of type 'X' is not assignable to parameter of type 'Y'.",
  "  Type 'X' is missing the following properties from type 'Y': a, b",
  '    Property c is incompatible.',
  'src/b.ts(1,1): warning TS6133: unused.',
].join('\n');

export const RUFF_OUTPUT = JSON.stringify([
  {
    cell: null,
    code: 'I001',
    filename: '/private/tmp/dg/b.py',
    location: { column: 1, row: 1 },
    message: 'Import block is un-sorted or un-formatted',
  },
  {
    cell: null,
    code: 'F401',
    filename: '/private/tmp/dg/b.py',
    location: { column: 8, row: 1 },
    message: '`os` imported but unused',
  },
]);

export const PYRIGHT_OUTPUT = JSON.stringify({
  version: '1.1.414',
  generalDiagnostics: [
    {
      file: '/private/tmp/dg/b.py',
      severity: 'error',
      message: 'Type "int" is not assignable to return type "str"',
      range: { start: { line: 4, character: 11 }, end: { line: 4, character: 12 } },
      rule: 'reportReturnType',
    },
    {
      file: '/private/tmp/dg/b.py',
      severity: 'warning',
      message: 'no rule',
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    },
  ],
});

export const ESLINT_OUTPUT = JSON.stringify([
  {
    filePath: '/repo/src/a.js',
    messages: [
      { ruleId: 'no-unused-vars', severity: 1, message: 'unused', line: 1, column: 5 },
      { ruleId: 'no-undef', severity: 2, message: 'undef', line: 2, column: 1 },
    ],
  },
]);

export const GNU_OUTPUT = 'src/x.c:10:3: error: expected ;\nsrc/x.c:11:1: warning: unused\nnote: ignore me';
