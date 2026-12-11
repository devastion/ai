import { describe, expect, it } from 'vite-plus/test';
import { mergeDuplicates } from '../src/diagnostics/merge.ts';
import type { Diagnostic } from '../src/diagnostics/parse.ts';

function problem(
  checker: Diagnostic['checker'],
  message: string,
  rule: string,
): Diagnostic {
  return {
    file: '/project/src/a.ts',
    line: 4,
    column: 7,
    severity: 'error',
    rule,
    message,
    checker,
  };
}

describe('mergeDuplicates', () => {
  it('lists a problem reported by a checker and a language server once', () => {
    const merged = mergeDuplicates([
      problem(
        'tsc',
        "Type 'string' is not assignable to type 'number'.",
        'TS2322',
      ),
      problem(
        'lsp:typescript',
        "Type 'string' is not assignable to type 'number'.",
        '2322',
      ),
    ]);
    expect(merged).toEqual([
      {
        ...problem(
          'tsc',
          "Type 'string' is not assignable to type 'number'.",
          'TS2322',
        ),
        alsoFrom: ['lsp:typescript'],
      },
    ]);
  });

  it('keeps different messages at the same position as separate entries', () => {
    const merged = mergeDuplicates([
      problem('tsc', 'first problem', 'TS2322'),
      problem('lsp:typescript', 'second problem', '2322'),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.every((d) => d.alsoFrom === undefined)).toBe(true);
  });
});
